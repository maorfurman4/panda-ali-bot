import { test } from "node:test";
import assert from "node:assert/strict";
import { publishReel, publishCarousel } from "../meta.js";

const TOKEN = "PAGE-TOKEN-SECRET";
// A fake Meta: records each call, answers like the docs (IG container -> upload -> status -> publish; FB start -> upload -> finish).
function fakeMeta({ igStatus = ["IN_PROGRESS", "FINISHED"], fail = null } = {}) {
  const calls = [];
  const statuses = [...igStatus];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url: u.origin + u.pathname, method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body });
    const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (fail && u.pathname.includes(fail)) return reply(400, { error: { message: "(#100) bad id", code: 100 } });
    if (u.pathname.endsWith("/IG/media")) return reply(200, { id: "C1", uri: "https://rupload.facebook.com/ig-api-upload/v27.0/C1" });
    if (u.pathname.includes("/ig-api-upload/")) return reply(200, { success: true });
    if (u.pathname.endsWith("/C1")) return reply(200, { status_code: statuses.shift() ?? "FINISHED" });
    if (u.pathname.endsWith("/IG/media_publish")) return reply(200, { id: "M1" });
    if (u.pathname.endsWith("/PAGE/video_reels")) return reply(200, JSON.parse(init.body).upload_phase === "start" ? { video_id: "V1", upload_url: "https://rupload.facebook.com/video-upload/v27.0/V1" } : { success: true });
    if (u.pathname.includes("/video-upload/")) return reply(200, { success: true });
    return reply(404, { error: { message: "unexpected" } });
  };
  return { fetch, calls };
}
const opts = (fetch) => ({ fetch, token: TOKEN, igId: "IG", pageId: "PAGE", sleep: async () => {} });

test("meta: a Reel goes to Instagram (container, upload, wait, publish) and to the Facebook Page (start, upload, finish)", async () => {
  const { fetch, calls } = fakeMeta();
  const video = Buffer.from("mp4-bytes");
  const out = await publishReel(video, "caption #tag", opts(fetch));
  assert.deepEqual(out, { instagram: { ok: true, id: "M1" }, facebook: { ok: true, id: "V1" } });
  const ig = calls.filter((c) => /IG|ig-api|C1/.test(c.url)).map((c) => `${c.method} ${c.url.split("/").slice(-2).join("/")}`);
  assert.deepEqual(ig, ["POST IG/media", "POST v27.0/C1", "GET v27.0/C1", "GET v27.0/C1", "POST IG/media_publish"]);
  const create = JSON.parse(calls[0].body.toString?.() ?? calls[0].body);
  assert.equal(create.media_type, "REELS");
  assert.equal(create.upload_type, "resumable");
  assert.equal(create.caption, "caption #tag");
  const upload = calls.find((c) => c.url.includes("/ig-api-upload/"));
  assert.equal(upload.headers.Authorization, `OAuth ${TOKEN}`);
  assert.equal(upload.headers.offset, "0");
  assert.equal(upload.headers.file_size, String(video.length));
  const finish = calls.filter((c) => c.url.endsWith("/PAGE/video_reels")).map((c) => JSON.parse(c.body));
  assert.deepEqual(finish.map((b) => b.upload_phase), ["start", "finish"]);
  assert.equal(finish[1].video_state, "PUBLISHED");
  assert.equal(finish[1].description, "caption #tag");
  assert.ok(calls.every((c) => c.url.startsWith("https://graph.facebook.com/v27.0/") || c.url.startsWith("https://rupload.facebook.com/")));
});

test("meta: one platform failing leaves the other published, and the error never holds the token", async () => {
  const { fetch } = fakeMeta({ fail: "/PAGE/video_reels" });
  const out = await publishReel(Buffer.from("x"), "c", opts(fetch));
  assert.equal(out.instagram.ok, true);
  assert.equal(out.facebook.ok, false);
  assert.match(out.facebook.error, /bad id/);
  assert.doesNotMatch(JSON.stringify(out), new RegExp(TOKEN));
});

test("meta: Instagram processing that ends in ERROR is a failure; a retry of one platform leaves the other alone", async () => {
  const { fetch, calls } = fakeMeta({ igStatus: ["IN_PROGRESS", "ERROR"] });
  const out = await publishReel(Buffer.from("x"), "c", { ...opts(fetch), only: "instagram" });
  assert.equal(out.instagram.ok, false);
  assert.match(out.instagram.error, /ERROR/);
  assert.equal(out.facebook, undefined);
  assert.ok(!calls.some((c) => c.url.includes("video_reels")));
});

test("meta: missing secrets fail plainly, with nothing sent", async () => {
  const { fetch, calls } = fakeMeta();
  const out = await publishReel(Buffer.from("x"), "c", { ...opts(fetch), token: "" });
  assert.equal(out.instagram.ok, false);
  assert.match(out.instagram.error, /META_PAGE_TOKEN/);
  assert.equal(calls.length, 0);
});

// Carousel: a recording fake that answers child/parent creation, status, publish, and Facebook photos/feed.
function fakeCarousel({ altError = false, notReady = 0, parentStatus = [] } = {}) {
  const calls = [];
  let n = 0;
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: u.pathname, method: init.method ?? "GET", body });
    const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (u.pathname.endsWith("/IG/media")) {
      if (altError && body.alt_text) return reply(400, { error: { message: typeof altError === "string" ? altError : `Invalid ALT_TEXT ${TOKEN}` } });
      return reply(200, { id: body.media_type === "CAROUSEL" ? "PARENT" : `K${++n}` });
    }
    if (u.pathname.endsWith("/PARENT")) return reply(200, { status_code: parentStatus.shift() ?? "FINISHED" });
    if (u.pathname.endsWith("/IG/media_publish") && notReady-- > 0) return reply(400, { error: { message: "Media ID is not available", code: 9007 } });
    if (u.pathname.endsWith("/IG/media_publish")) return reply(200, { id: "M1" });
    if (u.pathname.endsWith("/PAGE/photos")) return reply(200, { id: `P${++n}` });
    if (u.pathname.endsWith("/PAGE/feed")) return reply(200, { id: "F1" });
    return reply(404, { error: { message: "unexpected" } });
  };
  return { fetch, calls };
}
const URLS = [1, 2, 3, 4, 5].map((i) => `https://x.test/${i}.jpg`);
const ALTS = ["a1", "a2", "a3", "a4", "a5"];

test("meta: a carousel is 5 children, one CAROUSEL parent, then publish; Facebook attaches 5 photos", async () => {
  const { fetch, calls } = fakeCarousel();
  const out = await publishCarousel(URLS, "cap", ALTS, opts(fetch));
  assert.deepEqual(out, { instagram: { ok: true, id: "M1" }, facebook: { ok: true, id: "F1" } });
  const ig = calls.filter((c) => c.path.endsWith("/IG/media"));
  assert.equal(ig.length, 6);
  assert.deepEqual(ig[0].body, { image_url: URLS[0], is_carousel_item: true, alt_text: "a1" });
  const parent = ig[5].body;
  assert.equal(parent.media_type, "CAROUSEL");
  assert.equal(parent.children.split(",").length, 5);
  assert.equal(parent.caption, "cap");
  assert.ok(calls.some((c) => c.path.endsWith("/IG/media_publish") && c.body.creation_id === "PARENT"));
  const photos = calls.filter((c) => c.path.endsWith("/PAGE/photos"));
  assert.equal(photos.length, 5);
  assert.deepEqual(photos[0].body, { url: URLS[0], published: false });
  const feed = calls.find((c) => c.path.endsWith("/PAGE/feed")).body;
  assert.equal(feed.message, "cap");
  assert.equal(feed.attached_media.length, 5);
  assert.ok(feed.attached_media.every((m) => m.media_fbid));
});

test("meta: a carousel with only: facebook makes no Instagram call", async () => {
  const { fetch, calls } = fakeCarousel();
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "facebook" });
  assert.deepEqual(Object.keys(out), ["facebook"]);
  assert.ok(calls.every((c) => !c.path.includes("/IG")));
});

test("meta: an alt_text rejection retries all children once without alt_text, and no error holds the token", async () => {
  const { fetch, calls } = fakeCarousel({ altError: true });
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "instagram" });
  assert.equal(out.instagram.ok, true);
  const kids = calls.filter((c) => c.path.endsWith("/IG/media") && c.body.is_carousel_item);
  assert.equal(kids.length, 10); // 5 rejected with alt_text + 5 retried without
  assert.ok(kids.slice(5).every((c) => !("alt_text" in c.body)));
  const bad = await publishCarousel(URLS, "cap", ALTS, { ...opts(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: `boom ${TOKEN}` } }) })) });
  assert.equal(bad.instagram.ok, false);
  assert.ok(!JSON.stringify(bad).includes(TOKEN));
});

test("meta: a child failure that doesn't name alt_text also retries once without alt_text", async () => {
  const { fetch, calls } = fakeCarousel({ altError: "Invalid parameter" });
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "instagram" });
  assert.equal(out.instagram.ok, true);
  const kids = calls.filter((c) => c.path.endsWith("/IG/media") && c.body.is_carousel_item);
  assert.equal(kids.length, 10);
  assert.ok(kids.slice(5).every((c) => !("alt_text" in c.body)));
});

// Owner's press, 2026-12-24: Meta said FINISHED, then refused the publish with "Media ID is not available" (code 9007).
const publishes = (calls) => calls.filter((c) => c.path.endsWith("/IG/media_publish")).length;
test("meta: a container Meta calls not ready yet (9007) is published again, without new containers", async () => {
  const { fetch, calls } = fakeCarousel({ notReady: 2 });
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "instagram" });
  assert.deepEqual(out, { instagram: { ok: true, id: "M1" } });
  assert.equal(publishes(calls), 3);
  assert.equal(calls.filter((c) => c.path.endsWith("/IG/media")).length, 6);
});

test("meta: a 9007 answer on a container that did get published is a success, not a second publish", async () => {
  const { fetch, calls } = fakeCarousel({ notReady: 1, parentStatus: ["FINISHED", "PUBLISHED"] });
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "instagram" });
  assert.equal(out.instagram.ok, true);
  assert.equal(publishes(calls), 1);
});

test("meta: a container that never gets ready fails with Meta's own message", async () => {
  const { fetch } = fakeCarousel({ notReady: 999 });
  const out = await publishCarousel(URLS, "cap", ALTS, { ...opts(fetch), only: "instagram" });
  assert.deepEqual(out, { instagram: { ok: false, error: "Media ID is not available" } });
});
