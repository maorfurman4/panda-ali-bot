import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { carouselStore } from "../carousel/store.js";

const KEY = "SECRET-KEY-123";
const env = { SUPABASE_URL: "https://x.supabase.co/", SUPABASE_SERVICE_KEY: KEY };
const fake = (reply = () => []) => {
  const calls = [];
  const fetch = async (url, o) => { calls.push({ url, ...o }); const body = reply(url, o); return { ok: true, status: 200, json: async () => body, text: async () => "" }; };
  return { fetch, calls };
};

test("claimDraft PATCHes only waiting rows and returns null on []", async () => {
  const { fetch, calls } = fake();
  const s = carouselStore({ fetch, env });
  assert.equal(await s.claimDraft(7, "published"), null);
  assert.match(calls[0].url, /carousel_drafts\?id=eq\.7&status=eq\.waiting$/);
  assert.equal(calls[0].method, "PATCH");
  assert.deepEqual(JSON.parse(calls[0].body), { status: "published" });
});

test("claimDraft returns the row when claimed", async () => {
  const { fetch } = fake(() => [{ id: 7, status: "published" }]);
  assert.deepEqual(await carouselStore({ fetch, env }).claimDraft(7, "published"), { id: 7, status: "published" });
});

test("uploadImages uploads in order and returns public urls", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cs-"));
  const paths = [1, 2, 3].map((n) => { const p = join(dir, `${n}.jpg`); writeFileSync(p, Buffer.from([n])); return p; });
  const { fetch, calls } = fake();
  const urls = await carouselStore({ fetch, env }).uploadImages("k1", paths);
  assert.deepEqual(urls, [1, 2, 3].map((n) => `https://x.supabase.co/storage/v1/object/public/carousels/k1/${n}.jpg`));
  assert.equal(calls[1].url, "https://x.supabase.co/storage/v1/object/carousels/k1/2.jpg");
  assert.equal(calls[1].headers["x-upsert"], "true");
  assert.equal(calls[1].headers["Content-Type"], "image/jpeg");
});

test("saveDraft, getDraft, setPreview", async () => {
  const { fetch, calls } = fake((u, o) => (o.method === "POST" ? [{ id: 3 }] : [{ id: 3, caption: "c" }]));
  const s = carouselStore({ fetch, env });
  assert.deepEqual(await s.saveDraft({ product_id: "p" }), { id: 3 });
  assert.equal((await s.getDraft(3)).caption, "c");
  await s.setPreview(3, 99);
  assert.match(calls[1].url, /carousel_drafts\?id=eq\.3&select=\*/);
  assert.deepEqual(JSON.parse(calls[2].body), { preview_message_id: 99 });
});

test("purgeOld deletes storage objects of old non-waiting drafts, then empties image_urls", async () => {
  const urls = [1, 2].map((n) => `https://x.supabase.co/storage/v1/object/public/carousels/k9/${n}.jpg`);
  const { fetch, calls } = fake((u, o) => (o.method === "GET" ? [{ id: 5, image_urls: urls }] : []));
  await carouselStore({ fetch, env }).purgeOld(7);
  assert.match(calls[0].url, /status=neq\.waiting/);
  assert.match(calls[0].url, /created_at=lt\./);
  const del = calls.find((c) => c.method === "DELETE");
  assert.equal(del.url, "https://x.supabase.co/storage/v1/object/carousels");
  assert.deepEqual(JSON.parse(del.body), { prefixes: ["k9/1.jpg", "k9/2.jpg"] });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.match(patch.url, /id=eq\.5/);
  assert.deepEqual(JSON.parse(patch.body), { image_urls: [] });
});

test("no Supabase env: every method throws 'Supabase is not set'", async () => {
  const s = carouselStore({ fetch: fake().fetch, env: {} });
  for (const f of [() => s.uploadImages("k", ["/nope"]), () => s.saveDraft({}), () => s.getDraft(1), () => s.claimDraft(1, "skipped"), () => s.setPreview(1, 2), () => s.purgeOld()])
    await assert.rejects(f, /Supabase is not set/);
});

test("errors and urls never carry the key", async () => {
  const calls = [];
  const fetch = async (url) => { calls.push(url); return { ok: false, status: 401, json: async () => ({}), text: async () => KEY }; };
  const s = carouselStore({ fetch, env });
  await assert.rejects(() => s.getDraft(1), (e) => !e.message.includes(KEY) && /carousel_drafts: HTTP 401/.test(e.message));
  assert.ok(calls.every((u) => !u.includes(KEY)));
});
