import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { pickShots } from "../carousel/vision.js";

const jpeg = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#888" } }).jpeg().toBuffer();
const img = async (w, h) => ({ url: `u${w}x${h}`, jpeg: await jpeg(w, h), w, h });
const reply = (o) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });
const fake = (...answers) => { const calls = []; const gemini = async (models, body) => { calls.push({ models, body }); return reply(answers[Math.min(calls.length - 1, answers.length - 1)]); }; return { gemini, calls }; };
const P = { product_title: "silicone lids" };
const big = async (n) => Promise.all(Array.from({ length: n }, () => img(800, 800)));

test("4 valid uses: first 3 kept, in order", async () => {
  const d = fake({ cover: 0, uses: [1, 2, 3, 4].map((i) => ({ img: i, what: `w${i}` })) });
  const r = await pickShots(P, await big(5), "uses", d);
  assert.deepEqual(r, { cover: 0, uses: [1, 2, 3].map((i) => ({ img: i, what: `w${i}` })), format: "uses" });
  assert.equal(d.calls.length, 1);
  const parts = d.calls[0].body.contents[0].parts;
  assert.equal(parts.filter((x) => x.inlineData).length, 5);
});

test("a use on a 400x400 image is dropped", async () => {
  const imgs = [...(await big(3)), await img(400, 400), ...(await big(2))];
  const d = fake({ cover: 0, uses: [1, 2, 3, 4].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, imgs, "uses", d);
  assert.deepEqual(r.uses.map((u) => u.img), [1, 2, 4]);
});

test("a repeated image counts once", async () => {
  const d = fake({ cover: 0, uses: [1, 1, 2].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, await big(4), "uses", d);
  assert.match(r.reject, /uses/);
});

test("only 2 valid uses with format uses: reject", async () => {
  const d = fake({ cover: 0, uses: [1, 2].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, await big(4), "uses", d);
  assert.match(r.reject, /uses/);
  assert.equal(d.calls.length, 1);
});

test("beforeAfter without before/after: asked again as uses", async () => {
  const uses = [1, 2, 3].map((i) => ({ img: i, what: "x" }));
  const d = fake({ cover: 0, uses }, { cover: 0, uses });
  const r = await pickShots(P, await big(4), "beforeAfter", d);
  assert.equal(d.calls.length, 2);
  assert.equal(r.uses.length, 3);
  assert.equal(r.before, undefined);
});

test("mistakes with too few uses falls back: format uses goes to the writer", async () => {
  const d = fake({ cover: 0, uses: [1, 2].map((i) => ({ img: i, what: "x" })) }, { cover: 0, uses: [1, 2, 3].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, await big(4), "mistakes", d);
  assert.equal(d.calls.length, 2);
  assert.equal(r.format, "uses");
  const kept = await pickShots(P, await big(4), "mistakes", fake({ cover: 0, uses: [1, 2, 3].map((i) => ({ img: i, what: "x" })) }));
  assert.equal(kept.format, "mistakes");
});

test("beforeAfter with before/after is kept", async () => {
  const d = fake({ cover: 0, before: 1, after: 2, uses: [3, 4, 5].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, await big(6), "beforeAfter", d);
  assert.equal(d.calls.length, 1);
  assert.deepEqual([r.before, r.after], [1, 2]);
});

test("malformed JSON answer: reject, not a throw", async () => {
  const d = { gemini: async () => ({ candidates: [{ content: { parts: [{ text: "{nope" }] } }] }) };
  const r = await pickShots(P, await big(4), "uses", d);
  assert.ok(r.reject);
});

test("a Gemini call failure rethrows", async () => {
  const d = { gemini: async () => { throw new Error("quota"); } };
  await assert.rejects(pickShots(P, await big(4), "uses", d), /quota/);
});

test("a corrupt image is skipped, indexes stay", async () => {
  const imgs = await big(5);
  imgs[1] = { url: "bad", jpeg: Buffer.from("junk"), w: 800, h: 800 };
  const d = fake({ cover: 0, uses: [1, 2, 3, 4].map((i) => ({ img: i, what: "x" })) });
  const r = await pickShots(P, imgs, "uses", d);
  assert.deepEqual(r.uses.map((u) => u.img), [2, 3, 4]);
  assert.equal(d.calls[0].body.contents[0].parts.filter((x) => x.inlineData).length, 4);
});

test("before equal to after, or equal to a use, is treated as missing", async () => {
  const uses = [3, 4, 5].map((i) => ({ img: i, what: "x" }));
  for (const [before, after] of [[1, 1], [1, 3]]) {
    const d = fake({ cover: 0, before, after, uses }, { cover: 0, uses });
    const r = await pickShots(P, await big(6), "beforeAfter", d);
    assert.equal(d.calls.length, 2);
    assert.equal(r.before, undefined);
  }
});

test("unknown format throws", async () => {
  await assert.rejects(pickShots(P, await big(3), "nope", fake({})), /unknown/);
});
