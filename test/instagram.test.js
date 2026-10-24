import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { pickPost, formatCaption, findItem, publishCarousel, renderSlide, themeFor, THEMES, discountPercent } from "../instagram.js";
import { createApp } from "../server.js";
import { setup, textUpdate } from "./helpers.js";

const product = (id, extra = {}) => ({
  product_id: String(id),
  product_title: `Product ${id} with a long seller title`,
  product_main_image_url: `https://img.example/${id}.jpg`,
  promotion_link: `https://s.click.aliexpress.com/e/${id}`,
  target_sale_price: "39.90",
  target_original_price: "69.90",
  target_sale_price_currency: "ILS",
  evaluate_rate: "97.0%",
  lastest_volume: String(1000 - id),
  ...extra,
});
const post = (items, date = "2026-10-24") => ({ date, theme: "בית חכם", items });

test("pickPost: usable products only, nothing posted recently, codes continue from the last post", async () => {
  const found = [
    product(1),
    product(2, { evaluate_rate: "80%" }), // bad feedback
    product(3, { product_main_image_url: "" }), // no image
    product(4, { target_sale_price_currency: "USD" }),
    product(5), // posted last week
    product(6),
    product(7),
    product(8),
  ];
  const posts = [post([{ code: 101, product_id: "5" }, { code: 102, product_id: "9" }], "2026-10-17")];
  const searched = [];
  const p = await pickPost({ search: async (q) => (searched.push(q), found), date: "2026-10-24", posts });
  assert.deepEqual(searched, [themeFor("2026-10-24").en]);
  assert.deepEqual(p.items.map((i) => [i.code, i.product_id]), [[103, "1"], [104, "6"], [105, "7"], [106, "8"]]);
  assert.equal(p.theme, themeFor("2026-10-24").he);
  assert.equal(p.items[0].promotion_link, "https://s.click.aliexpress.com/e/1");
});

test("pickPost: fewer than 3 usable products throws instead of posting a thin carousel", async () => {
  await assert.rejects(pickPost({ search: async () => [product(1), product(2)], date: "2026-10-24", posts: [] }), /only 2 usable/);
});

test("themes rotate one per day", () => {
  assert.notEqual(themeFor("2026-10-24"), themeFor("2026-10-25"));
  assert.equal(themeFor("2026-10-24"), themeFor(new Date(Date.parse("2026-10-24") + THEMES.length * 86_400_000).toISOString().slice(0, 10)));
});

test("caption lists every product with price and code, the bio pointer and the disclosure", () => {
  const caption = formatCaption(post([{ code: 101, ...product(1) }, { code: 102, ...product(2) }]));
  assert.match(caption, /דילים של היום: בית חכם/);
  assert.match(caption, /1️⃣ Product 1 .* · ₪39\.90 · קוד 101/);
  assert.match(caption, /2️⃣ .* קוד 102/);
  assert.match(caption, /בביו/);
  assert.match(caption, /קישורי שותפים/);
  assert.ok(caption.length < 2200, "Instagram caption limit");
});

test("discount badge only for a believable 5–80% discount", () => {
  assert.equal(discountPercent(product(1)), 43);
  assert.equal(discountPercent(product(1, { target_original_price: "40.50" })), null);
  assert.equal(discountPercent(product(1, { target_original_price: "399" })), null);
});

test("findItem finds a code across posts", () => {
  const posts = [post([{ code: 101 }]), post([{ code: 102 }, { code: 103 }])];
  assert.equal(findItem(posts, "103").code, 103);
  assert.equal(findItem(posts, 999), null);
});

test("publishCarousel: one container per image, a carousel with caption, waits for FINISHED, then publishes", async () => {
  const calls = [];
  let statusChecks = 0;
  const fetch = async (url, opts = {}) => {
    const params = Object.fromEntries(opts.body ?? new URL(url).searchParams);
    calls.push({ path: new URL(url).pathname, method: opts.method ?? "GET", params });
    const path = new URL(url).pathname;
    const data =
      path === "/c9" ? { status_code: ++statusChecks < 2 ? "IN_PROGRESS" : "FINISHED" }
      : path.endsWith("/media_publish") ? { id: "M1" }
      : params.media_type === "CAROUSEL" ? { id: "c9" }
      : { id: `child-${calls.length}` };
    return new Response(JSON.stringify(data));
  };
  const id = await publishCarousel({ token: "T", userId: "U1", imageUrls: ["https://s/ig/101.jpg", "https://s/ig/102.jpg"], caption: "hi", fetch, sleep: async () => {} });
  assert.equal(id, "M1");
  assert.deepEqual(calls.slice(0, 2).map((c) => [c.path, c.params.image_url, c.params.is_carousel_item]), [
    ["/U1/media", "https://s/ig/101.jpg", "true"],
    ["/U1/media", "https://s/ig/102.jpg", "true"],
  ]);
  assert.deepEqual(calls[2].params, { media_type: "CAROUSEL", children: "child-1,child-2", caption: "hi", access_token: "T" });
  assert.equal(statusChecks, 2);
  assert.deepEqual([calls.at(-1).path, calls.at(-1).params.creation_id], ["/U1/media_publish", "c9"]);
});

test("publishCarousel: a container ERROR stops before publishing, API errors carry Meta's message", async () => {
  const fail = async (url) => new Response(JSON.stringify(new URL(url).pathname === "/c9" ? { status_code: "ERROR" } : { id: "c9" }));
  await assert.rejects(publishCarousel({ token: "T", userId: "U1", imageUrls: ["https://s/1.jpg"], caption: "", fetch: fail, sleep: async () => {} }), /ERROR/);
  const denied = async () => new Response(JSON.stringify({ error: { message: "Invalid OAuth access token" } }), { status: 400 });
  await assert.rejects(publishCarousel({ token: "T", userId: "U1", imageUrls: ["https://s/1.jpg"], caption: "", fetch: denied }), /Invalid OAuth/);
});

test("renderSlide: a 1080x1080 JPEG from the product photo", async () => {
  const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#3366ff" } }).png().toBuffer();
  const jpg = await renderSlide({ code: 101, ...product(1) }, { fetch: async () => new Response(photo) });
  const meta = await sharp(jpg).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 1080, 1080]);
  await assert.rejects(renderSlide(product(1), { fetch: async () => new Response("", { status: 404 }) }), /HTTP 404/);
});

test("server: /ig/<code>.jpg serves the slide (rendered once), unknown codes are 404", async () => {
  const { bot } = setup();
  let renders = 0;
  const app = createApp({ bot, mode: "polling", posts: [post([{ code: 101, ...product(1) }])], render: async () => (renders++, Buffer.from("jpg")) });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${base}/ig/101.jpg`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type"), /^image\/jpeg/);
    }
    assert.equal(renders, 1);
    assert.equal((await fetch(`${base}/ig/999.jpg`)).status, 404);
    assert.equal((await fetch(`${base}/ig/abc`)).status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("bot: a post code in private gets the product card with its link; unknown codes get a hint; groups ignore codes", async () => {
  const searched = [];
  const igPosts = [post([{ code: 101, ...product(1) }, { code: 102, ...product(2) }])];
  const { bot, sent } = setup({ igPosts, search: async (q) => (searched.push(q), []) });
  await bot.handleUpdate(textUpdate("102", { chat: "private" }));
  assert.match(sent()[0].body, /Product 2/);
  assert.match(sent()[0].body, /s\.click\.aliexpress\.com\/e\/2/);
  await bot.handleUpdate(textUpdate("קוד #101", { chat: "private", userId: 8 }));
  assert.match(sent()[1].body, /Product 1/);
  await bot.handleUpdate(textUpdate("555", { chat: "private", userId: 9 }));
  assert.match(sent()[2].body, /לא מצאתי את הקוד/);
  await bot.handleUpdate(textUpdate("101"));
  assert.equal(sent().length, 3, "silent in groups");
  assert.deepEqual(searched, [], "codes never become searches");
});

test("bot: /start ig (the bio link) shows the latest post with every link", async () => {
  const igPosts = [post([{ code: 101, ...product(1) }], "2026-10-23"), post([{ code: 102, ...product(2) }, { code: 103, ...product(3) }])];
  const { bot, sent } = setup({ igPosts });
  await bot.handleUpdate(textUpdate("/start ig", { chat: "private" }));
  const body = sent()[0].body;
  assert.match(body, /דילים של היום: בית חכם/);
  assert.match(body, /e\/2/);
  assert.match(body, /e\/3/);
  assert.doesNotMatch(body, /e\/1\b/);
});
