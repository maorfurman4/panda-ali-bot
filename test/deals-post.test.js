import test from "node:test";
import assert from "node:assert/strict";
import { postCarouselToDeals } from "../carousel/deals-post.js";

const fake = () => {
  const calls = [];
  return { calls, api: { sendPhoto: async (...a) => (calls.push(["photo", ...a]), {}), sendMediaGroup: async (...a) => (calls.push(["album", ...a]), []), sendMessage: async (...a) => (calls.push(["text", ...a]), {}) } };
};
const draft = { image_urls: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg", "https://x/4.jpg"], texts: { title: "דברים לרכב", emoji: "🚗", products: [{ id: "111", name: "מחזיק טלפון" }, { id: "222", name: "שואב אבק" }] } };

test("deals post: all the slides as one collage photo, then the title and a numbered affiliate link per product", async () => {
  const { api, calls } = fake();
  let got;
  const collage = async (urls, opts) => ((got = [urls, opts]), Buffer.from("jpg"));
  const ok = await postCarouselToDeals(api, "-100", draft, async (url) => `aff:${url}`, collage);
  assert.equal(ok, true);
  assert.deepEqual(got[0], draft.image_urls.slice(0, 3)); // the cover and the 2 products; the closing "links in bio" slide stays on Instagram
  assert.equal(got[1].badges, false);
  assert.equal(calls[0][0], "photo");
  assert.equal(calls[0][1], "-100");
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1], "-100");
  assert.equal(calls[1][2], "🚗 2 דברים לרכב\n\n1. מחזיק טלפון\naff:https://www.aliexpress.com/item/111.html\n\n2. שואב אבק\naff:https://www.aliexpress.com/item/222.html");
});

test("deals post: a link that fails falls back to the plain product URL", async () => {
  const { api, calls } = fake();
  await postCarouselToDeals(api, "-100", draft, async () => { throw new Error("api down"); }, async () => Buffer.from("jpg"));
  assert.match(calls[1][2], /1\. מחזיק טלפון\nhttps:\/\/www\.aliexpress\.com\/item\/111\.html/);
});

test("deals post: a draft without a product list (the old daily carousel) posts nothing", async () => {
  const { api, calls } = fake();
  assert.equal(await postCarouselToDeals(api, "-100", { image_urls: ["u"], texts: { cover: "x" } }, async (u) => u), false);
  assert.deepEqual(calls, []);
});

test("deals post: when the collage can't be made, the slides go as an album", async () => {
  const { api, calls } = fake();
  await postCarouselToDeals(api, "-100", draft, async (u) => u, async () => null);
  assert.deepEqual(calls[0], ["album", "-100", draft.image_urls.slice(0, 3).map((media) => ({ type: "photo", media }))]);
  assert.equal(calls[1][0], "text");
});
