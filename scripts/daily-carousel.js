// The daily image carousel (by .github/workflows/daily-carousel.yml): finds a hit product (1000+ sold, 95%+ positive, not
// used by the carousel or the reels), Gemini (free tier) picks the cover and 3 use photos and writes the Hebrew texts,
// Chrome renders 5 slides, the slides go to Supabase as a waiting draft, and the owner gets them through the Reels approve
// bot with the caption and the publish / skip buttons (cpub#<id>, cskip#<id>). A press is handled by the server.
// Nothing good today, texts that fail the checks, or Gemini out of quota: a short note instead.
// Env: REELS_BOT_TOKEN, DEALS_OWNER_ID (or ADMIN_USER_ID), GEMINI_API_KEY, ALI_APP_KEY, ALI_APP_SECRET, ALI_TRACKING_ID,
// SUPABASE_URL, SUPABASE_SERVICE_KEY. CAROUSEL_STATE (carousel-state.json), REELS_STATE (reels-state.json, read only),
// CAROUSEL_PRODUCT: this product id instead of the pick; CAROUSEL_DRY=true: build, send nothing, keep the state;
// CAROUSEL_AUTO=true: a scheduled start, at most one a day; CAROUSEL_OUT: work dir.
// Usage: node scripts/daily-carousel.js
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { Api, InputFile, InputMediaBuilder } from "grammy";
import { apiCall, searchProducts } from "../aliexpress.js";
import { station, safeError, whereOf, paused } from "../aura-report.js";
import { pickProduct, queriesFor, markUsed, markSkipped, sentToday, geminiAny } from "../reel-style3.js";
import { carouselWeakness, teasers, caption } from "../carousel/rules.js";
import { pickShots } from "../carousel/vision.js";
import { writeCarousel } from "../carousel/write.js";
import { renderSlides } from "../carousel/render.js";
import { carouselStore } from "../carousel/store.js";
import { supabaseApprovals } from "../reels.js";
import { photoUrls, draftKey, skipList, trustOf, overBudget, failureKind, jobFormat } from "../carousel/job.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const dry = env.CAROUSEL_DRY === "true";
const auto = env.CAROUSEL_AUTO === "true";
const owner = env.DEALS_OWNER_ID || env.ADMIN_USER_ID;
const api = env.REELS_BOT_TOKEN ? new Api(env.REELS_BOT_TOKEN) : null;
const out = env.CAROUSEL_OUT || join(ROOT, "carousel-out");
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
const stateFile = env.CAROUSEL_STATE || "carousel-state.json";
const state = readJson(stateFile);
const reelsState = readJson(env.REELS_STATE || "reels-state.json"); // read only: products the reels showed are not shown again
if (dry) process.env.AURA_REPORT = "off";
if (await paused("carousel")) process.exit(0);
if (!dry && (!api || !owner)) throw new Error("sending needs REELS_BOT_TOKEN and DEALS_OWNER_ID (or CAROUSEL_DRY=true)");
if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is missing");
const note = async (text) => (console.log(`note: ${text}`), dry ? null : api.sendMessage(owner, `🖼 קרוסלת היום: ${text}`));
const log = (l) => console.log(`  ${l}`);
let open = null;
const start = (id, headline) => (open = id, station("carousel", id, "working", headline));
const done = (id, headline, metrics) => (open = null, station("carousel", id, "done", headline, metrics));
const failed = (id, headline) => (open = null, station("carousel", id, "error", headline));
const started = Date.now();
const late = () => overBudget(started);
const GEMINI_DOWN = "Gemini לא ענה (מכסה או עומס), אין קרוסלה היום.";
const GEMINI_SLOW = "Gemini איטי מדי היום, אין קרוסלה היום.";
// Every Gemini call goes through here: none starts past the budget, and its failures are tagged so only they get the Gemini note.
const slowError = () => Object.assign(new Error("time budget used up"), { slow: true });
async function gemini(models, body, deps) {
  if (late()) throw slowError();
  try { return await geminiAny(models, body, deps); } catch (e) { throw Object.assign(e, { gemini: true }); }
}
const deps = { log, gemini };
// A Gemini failure or the budget: the matching note, exit 0, nothing skipped (not the product's fault). Anything else rethrows.
async function geminiStop(e, stationId) {
  const kind = failureKind(e);
  if (!kind) throw e;
  console.error(e);
  await failed(stationId, kind === "slow" ? "Gemini איטי מדי, אין קרוסלה" : "Gemini לא ענה, אין קרוסלה");
  return note(kind === "slow" ? GEMINI_SLOW : GEMINI_DOWN);
}
const MAX_TRIES = 5;
const day = Math.floor(Date.now() / 864e5);
const format = jobFormat(day); // never beforeAfter: before/after photos are not rendered in v1
let candidates = 0; // products whose photos went to Gemini
let stop = null; // a Gemini failure or the budget inside accept (pickProduct turns throws into reasons)

// The product's photos, downloaded and measured; a photo that fails is left out.
async function photos(p, dir) {
  mkdirSync(dir, { recursive: true });
  const got = await Promise.all(photoUrls(p).map(async (url) => {
    try {
      const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).rotate().jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
      return { url, jpeg: data, w: info.width, h: info.height };
    } catch (e) { log(`photo ${url}: ${e.message}`); return null; }
  }));
  const images = got.filter(Boolean);
  images.forEach((im, i) => writeFileSync(im.path = join(dir, `photo${i}.jpg`), im.jpeg));
  return images;
}

// Photos plus Gemini's pick, once per product. Returns true or why the product can't carry a carousel.
const picked = new Map();
async function shotsFor(p, forced = false) {
  const why = forced ? null : carouselWeakness(p); // a forced product is only logged against the gate, as in the reels
  if (why) return why;
  candidates++;
  const images = await photos(p, join(out, String(p.product_id)));
  if (!images.length) return "no photos downloaded";
  const shots = await pickShots(p, images, format, deps);
  if (shots.reject) return shots.reject;
  picked.set(String(p.product_id), { shots, images });
  return true;
}

async function product() {
  if (env.CAROUSEL_PRODUCT) {
    const r = await apiCall("aliexpress.affiliate.productdetail.get", { product_ids: env.CAROUSEL_PRODUCT, target_currency: "ILS", target_language: "EN", country: "IL", tracking_id: env.ALI_TRACKING_ID });
    const p = [].concat(r.products?.product ?? [])[0];
    if (!p) throw new Error(`product ${env.CAROUSEL_PRODUCT} not found`);
    log(`forced product: ${carouselWeakness(p) ?? "qualifies"}`);
    return p;
  }
  return pickProduct(queriesFor(day), { used: skipList(state, reelsState), weak: carouselWeakness, log,
    // after 5 tries, Gemini down or the budget used up, no more searches
    search: async (q) => (late() && (stop ??= slowError()), candidates >= MAX_TRIES || stop ? [] : (await Promise.all([1, 2].map((page) => searchProducts(q, { lang: "EN", shorten: false, page }).catch(() => [])))).flat()),
    accept: async (p) => {
      if (candidates >= MAX_TRIES || stop) return "no more tries today";
      if (late()) return (stop = slowError()).message;
      // any throw stops the search: pickProduct would make it a skip reason, but only a reject or a weakness is one.
      // main() hands stop to geminiStop, which notes a Gemini failure or the budget and rethrows anything else.
      try { return await shotsFor(p); } catch (e) { stop = e; throw e; }
    } });
}

function skip(id, why) {
  if (dry || env.CAROUSEL_PRODUCT) return; // a forced or dry run never changes what the daily pick skips
  writeFileSync(stateFile, JSON.stringify(markSkipped(state, id, why)));
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, "skipped=true\n");
  console.log(`product ${id} skipped from now on: ${why}`);
}

async function main() {
  if (auto && !env.CAROUSEL_PRODUCT && !dry && sentToday(state) >= 1) {
    await station("carousel", "pick", "done", "הקרוסלה של היום כבר נשלחה, אין מה לעשות");
    return console.log("today's carousel already reached the owner: nothing to do");
  }
  await start("pick", env.CAROUSEL_PRODUCT ? "טוען את המוצר שנבחר ידנית" : "מחפש מוצר ובוחר תמונות");
  const p = await product();
  if (stop) return geminiStop(stop, "pick");
  if (p && env.CAROUSEL_PRODUCT) {
    try {
      const why = await shotsFor(p, true);
      if (why !== true) { await failed("pick", "המוצר שנבחר לא מתאים לקרוסלה"); return note(`המוצר ${p.product_id} לא מתאים לקרוסלה (${why}).`); }
    } catch (e) { return geminiStop(e, "pick"); }
  }
  await done("pick", p ? "נבחר מוצר ותמונות לקרוסלה" : "לא נמצא היום מוצר מתאים, אין קרוסלה", env.CAROUSEL_PRODUCT ? undefined : { candidates });
  if (!p) return note("לא נמצא מוצר מתאים היום");
  const id = String(p.product_id);
  const { shots, images } = picked.get(id);
  const fmt = shots.format; // "uses" when pickShots fell back
  console.log(`product ${id}: ${p.product_title}\n  sold ${p.lastest_volume}, ${p.evaluate_rate} positive, format ${fmt}, ${images.length} photos`);
  const work = join(out, id);
  writeFileSync(join(work, "product.json"), JSON.stringify(p, null, 1));
  writeFileSync(join(work, "shots.json"), JSON.stringify({ format: fmt, shots, photos: images.map((im) => im.url) }, null, 1));

  await start("write", "Gemini כותב את הטקסטים");
  let w;
  try { w = await writeCarousel(p, shots, fmt, { deps }); } catch (e) { return geminiStop(e, "write"); }
  if (w.errors) {
    await failed("write", "הטקסטים לא עברו את הבדיקות, אין קרוסלה");
    skip(id, w.errors[0]);
    return note(`הטקסטים ל${p.product_title.slice(0, 50)} לא עברו את הבדיקות, אז לא בניתי קרוסלה. (${w.errors.slice(0, 3).join("; ").slice(0, 400)})`);
  }
  await done("write", "הטקסטים נכתבו");
  const text = caption(w);
  writeFileSync(join(work, "texts.json"), JSON.stringify(w, null, 1));

  await start("render", "מעצב את 5 השקפים");
  const slides = await renderSlides({
    texts: w.texts, teasers: teasers(day), trust: trustOf(p),
    images: { cover: images[shots.cover].path, uses: shots.uses.map((u) => images[u.img].path) },
  }, out);
  await done("render", "5 השקפים מוכנים", { slides: slides.length });
  writeFileSync(join(out, "caption.txt"), text);
  console.log(`slides: ${slides.join(", ")}\n\n--- caption ---\n${text}`);
  if (dry) return console.log("dry run: nothing sent, state unchanged");

  await start("preview", "שומר את הטיוטה ושולח לאישור בטלגרם");
  const store = carouselStore();
  const image_urls = await store.uploadImages(draftKey(id, env.GITHUB_RUN_ID || Date.now()), slides);
  const { id: draft } = await store.saveDraft({ product_id: id, texts: w.texts, caption: text, alts: w.alts, image_urls });
  await api.sendMediaGroup(owner, slides.map((f, i) => InputMediaBuilder.photo(new InputFile(f, `slide${i + 1}.jpg`))));
  const sent = await api.sendMessage(owner, text, { reply_markup: { inline_keyboard: [[{ text: "✅ לפרסם", callback_data: `cpub#${draft}` }, { text: "⏭ לדלג", callback_data: `cskip#${draft}` }]] } });
  await store.setPreview(draft, sent.message_id).catch((e) => console.error(`setPreview: ${e.message}`)); // the owner has it; never fail here
  writeFileSync(stateFile, JSON.stringify(markUsed(state, id, null, Date.now(), auto))); // only after the owner has it
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, "sent=true\n");
  await done("preview", "הקרוסלה נשלחה עם כפתורי פרסום ודילוג");
  // AURA shows the waiting carousel (display only: /reels/decide refuses kind "carousel"); a failure here only logs.
  await supabaseApprovals().insert({ bot: "carousel", kind: "carousel", title: String(p.product_title).slice(0, 80), payload: { chat_id: String(owner), message_id: sent.message_id, draft_id: draft } })
    .catch((e) => console.error(`carousel: no AURA approval row (${e.message}); the Telegram buttons work as before`));
  await station("carousel", "approve", "working", "מחכה לאישור שלך בטלגרם");
  console.log(`sent to the owner (draft ${draft}); carousel state saved`);
  try { console.log(`purged images of ${await store.purgeOld()} old drafts`); } catch (e) { console.error(`purgeOld: ${e.message}`); }
}

try {
  await main();
} catch (e) {
  console.error(e);
  if (open) await station("carousel", open, "error", safeError(e), { where: whereOf(e) });
  await note(`נכשל: ${String(e.message).slice(0, 600)}`).catch(() => {});
  process.exit(1);
}
