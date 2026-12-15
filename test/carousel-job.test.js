import { test } from "node:test";
import assert from "node:assert/strict";
import { photoUrls, draftKey, skipList, trustOf, overBudget, failureKind, BUDGET_MS } from "../carousel/job.js";
import { pickProduct } from "../reel-style3.js";

test("photoUrls: main first, https only, deduped, at most 8", () => {
  const p = { product_main_image_url: "https://a/0.jpg", product_small_image_urls: { string: ["https://a/0.jpg", "http://a/x.jpg", ...Array.from({ length: 10 }, (_, i) => `https://a/${i + 1}.jpg`)] } };
  const u = photoUrls(p);
  assert.equal(u.length, 8);
  assert.equal(u[0], "https://a/0.jpg");
  assert.ok(u.every((x) => x.startsWith("https://")));
  assert.equal(new Set(u).size, 8);
  assert.deepEqual(photoUrls({ product_main_image_url: "https://a/0.jpg" }), ["https://a/0.jpg"]);
  assert.deepEqual(photoUrls({}), []);
});

test("draftKey: Israel date, product, run", () => {
  assert.equal(draftKey("1005", "77", Date.UTC(2026, 11, 15, 23, 0)), "2026-12-16-1005-77"); // 01:00 in Israel
});

test("skipList: carousel used + skipped and the reels' used + skipped, once each", () => {
  const c = { used: [{ id: "1" }], skipped: [{ id: "2" }] };
  const r = { used: [{ id: "3" }, { id: "1" }], skipped: [{ id: "4" }] };
  assert.deepEqual(skipList(c, r).sort(), ["1", "2", "3", "4"]);
  assert.deepEqual(skipList({}, {}), []);
});

test("trustOf: sold with commas, rating as a number", () => {
  assert.deepEqual(trustOf({ lastest_volume: "4285", evaluate_rate: "98.0%" }), { sold: "4,285", rating: 98 });
});

test("pickProduct: the carousel's own gate lets a product with no seller video through", async () => {
  const p = { product_id: 1, lastest_volume: 5000, evaluate_rate: "97%", product_title: "Lids" };
  assert.equal(await pickProduct(["q"], { search: async () => [p] }), null); // the reels' gate needs a video
  assert.equal((await pickProduct(["q"], { search: async () => [p], weak: () => null })).product_id, 1);
});

test("overBudget: 20 minutes from the start", () => {
  assert.equal(BUDGET_MS, 20 * 60e3);
  assert.equal(overBudget(0, 20 * 60e3), false);
  assert.equal(overBudget(0, 20 * 60e3 + 1), true);
});

test("failureKind: only tagged Gemini failures and the budget are Gemini stops", () => {
  assert.equal(failureKind(Object.assign(new Error("x"), { slow: true })), "slow");
  assert.equal(failureKind(Object.assign(new Error("The operation was aborted due to timeout"), { gemini: true })), "gemini");
  assert.equal(failureKind(new TypeError("Cannot read properties of undefined")), null);
  assert.equal(failureKind(new Error("gemini lookalike, untagged")), null);
});
