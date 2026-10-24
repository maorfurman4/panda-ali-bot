// Daily Instagram carousel: picks today's products, renders one square slide per product and writes the caption.
// Every product gets a short code; the caption sends people to the bot (bio link), which answers a code with the link.
// Posts live in instagram/posts.json (committed by the daily GitHub Action, so the deployed bot and server know them).
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { filterProducts, rankProducts, dedupeProducts, shortTitle, formatPrice, DISCLOSURE } from "./format.js";

export const POSTS_FILE = new URL("./instagram/posts.json", import.meta.url);
const KEEP_POSTS = 30; // codes stay answerable for a month
const FIRST_CODE = 101;
const SLIDE = 1080;
const FETCH_TIMEOUT_MS = 8000;
const NUMBERS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
// Fields the bot's formatCard reads, so a stored item renders like a search result.
const KEEP_FIELDS = ["product_id", "product_title", "product_main_image_url", "target_sale_price", "target_original_price", "target_sale_price_currency", "evaluate_rate", "lastest_volume", "promotion_link"];

// One theme a day, in rotation. `en` is the AliExpress search, `he` the caption headline.
export const THEMES = [
  { he: "גאדג'טים למטבח", en: "kitchen gadgets" },
  { he: "אביזרים לרכב", en: "car accessories" },
  { he: "אביזרים לטלפון", en: "phone accessories" },
  { he: "בית חכם", en: "smart home" },
  { he: "סידור וארגון בבית", en: "home storage organizer" },
  { he: "אוזניות ורמקולים", en: "wireless earbuds bluetooth speaker" },
  { he: "כלי עבודה", en: "tools set" },
  { he: "קמפינג וטיולים", en: "camping gear" },
  { he: "ספורט וכושר", en: "fitness equipment" },
  { he: "תאורה לבית", en: "led lights home" },
  { he: "גיימינג", en: "gaming accessories" },
  { he: "צעצועים לילדים", en: "kids toys" },
  { he: "טיפוח ויופי", en: "beauty tools" },
  { he: "חיות מחמד", en: "pet supplies" },
];

export const themeFor = (date) => THEMES[Math.floor(Date.parse(date) / 86_400_000) % THEMES.length];

export function loadPosts(file = POSTS_FILE) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e; // a corrupt file must not silently reset the codes
  }
}

export const savePosts = (posts, file = POSTS_FILE) => writeFileSync(file, JSON.stringify(posts.slice(-KEEP_POSTS), null, 2) + "\n");

export const findItem = (posts, code) => posts.flatMap((p) => p.items).find((i) => i.code === Number(code)) ?? null;

// Best products for today's theme: good feedback, an image, an ILS price and a link; nothing posted in the last month.
export async function pickPost({ search, date, posts, count = 5 }) {
  const theme = themeFor(date);
  const recent = new Set(posts.flatMap((p) => p.items.map((i) => i.product_id)));
  const usable = filterProducts(await search(theme.en)).filter(
    (p) =>
      /^https:\/\//.test(p.product_main_image_url ?? "") &&
      /^https:\/\//.test(p.promotion_link ?? "") &&
      p.target_sale_price_currency === "ILS" &&
      !recent.has(p.product_id),
  );
  const chosen = dedupeProducts(rankProducts(usable)).slice(0, count);
  if (chosen.length < 3) throw new Error(`only ${chosen.length} usable products for "${theme.en}"`);
  const next = Math.max(FIRST_CODE - 1, ...posts.flatMap((p) => p.items.map((i) => i.code))) + 1;
  const items = chosen.map((p, i) => ({ code: next + i, ...Object.fromEntries(KEEP_FIELDS.map((k) => [k, p[k]])) }));
  return { date, theme: theme.he, items };
}

const price = (i) => formatPrice(i.target_sale_price, i.target_sale_price_currency);

// Discount % only when believable (same 5–80% rule as the Telegram card).
export function discountPercent(i) {
  const s = Number(i.target_sale_price);
  const o = Number(i.target_original_price);
  const d = s > 0 && o > s ? Math.round((1 - s / o) * 100) : 0;
  return d >= 5 && d < 80 ? d : null;
}

export function formatCaption(post) {
  return [
    `🐼 דילים של היום: ${post.theme}`,
    "",
    ...post.items.map((i, n) => `${NUMBERS[n]} ${shortTitle(i.product_title)} · ${price(i)} · קוד ${i.code}`),
    "",
    "🔗 רוצים קישור? שלחו את הקוד לבוט שלנו בטלגרם – הקישור בביו 👆",
    DISCLOSURE,
    "",
    "#עליאקספרס #אליאקספרס #דילים #aliexpress #aliexpressisrael #קניותברשת",
  ].join("\n");
}

// Instagram API with Instagram Login (checked 2026-10-24): containers for each image, one CAROUSEL container,
// wait for status_code FINISHED, then media_publish. Images are fetched by Meta, so the URLs must be public.
// https://developers.facebook.com/docs/instagram-platform/content-publishing/
const GRAPH = "https://graph.instagram.com";
const STATUS_TRIES = 30;
const STATUS_EVERY_MS = 10_000;

export async function graph(path, { token, params = {}, method = "GET", fetch = globalThis.fetch }) {
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = method === "GET" ? `${GRAPH}${path}?${body}` : `${GRAPH}${path}`;
  const res = await fetch(url, method === "GET" ? {} : { method, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Instagram ${path}: ${data.error?.message ?? `HTTP ${res.status}`}`);
  return data;
}

export async function publishCarousel({ token, userId, imageUrls, caption, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const call = (path, params, method = "POST") => graph(path, { token, params, method, fetch });
  const children = [];
  for (const image_url of imageUrls) children.push((await call(`/${userId}/media`, { image_url, is_carousel_item: "true" })).id);
  const { id } = await call(`/${userId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption });
  for (let i = 0; ; i++) {
    const { status_code } = await call(`/${id}`, { fields: "status_code" }, "GET");
    if (status_code === "FINISHED") break;
    if (status_code === "ERROR" || status_code === "EXPIRED" || i >= STATUS_TRIES) throw new Error(`carousel container ${id}: ${status_code}`);
    await sleep(STATUS_EVERY_MS);
  }
  return (await call(`/${userId}/media_publish`, { creation_id: id })).id;
}

const pill = (w, h, fill, text, size) =>
  Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>` +
      `<text x="${w / 2}" y="${h / 2 + size * 0.35}" font-family="sans-serif" font-size="${size}" font-weight="bold" fill="#ffffff" text-anchor="middle">${text}</text>` +
      `</svg>`,
  );

// Square JPEG: product photo on white, price pill at the bottom, code pill top-right, discount pill top-left.
// Text is digits and ₪ only, so no Hebrew font is needed on the server.
// shortcut: the system sans-serif font draws the text; on a server with no fonts at all the pills show empty.
export async function renderSlide(item, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(item.product_main_image_url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`image HTTP ${res.status}`);
  const photo = await sharp(Buffer.from(await res.arrayBuffer()))
    .resize(SLIDE - 120, SLIDE - 260, { fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const p = price(item);
  const priceW = 100 + p.length * 44;
  const d = discountPercent(item);
  const layers = [
    { input: photo, left: 60, top: 120 },
    { input: pill(priceW, 120, "#E62E04", p, 76), left: Math.round((SLIDE - priceW) / 2), top: SLIDE - 150 },
    { input: pill(240, 84, "#222222", `#${item.code}`, 50), left: SLIDE - 270, top: 30 },
    ...(d ? [{ input: pill(200, 84, "#F5B700", `-${d}%`, 50), left: 30, top: 30 }] : []),
  ];
  return sharp({ create: { width: SLIDE, height: SLIDE, channels: 3, background: "#ffffff" } })
    .composite(layers)
    .jpeg({ quality: 88 })
    .toBuffer();
}
