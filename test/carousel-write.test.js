import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { writeCarousel } from "../carousel/write.js";
import { textProblems, FORMATS } from "../carousel/rules.js";

const EXAMPLES = JSON.parse(readFileSync(new URL("../carousel/examples.json", import.meta.url)));
const reply = (o) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] });
const textOf = (body) => body.contents[0].parts.map((x) => x.text ?? "").join("\n");
const isCheck = (body) => textOf(body).startsWith("You check");
// writes: answers for write calls in order; checks: answers for checker calls in order
const fake = (writes, checks = [{ ok: true, problems: [] }]) => {
  const calls = [];
  const gemini = async (models, body) => {
    calls.push({ models, body, check: isCheck(body) });
    const list = isCheck(body) ? checks : writes, n = calls.filter((c) => c.check === isCheck(body)).length;
    return reply(list[Math.min(n - 1, list.length - 1)]);
  };
  return { gemini, calls };
};
const good = () => ({
  ...structuredClone(EXAMPLES[0]).texts,
  line: EXAMPLES[0].line, tags: [...EXAMPLES[0].tags],
  alts: ["a", "b", "c", "d", "e"],
});
const P = { product_title: "silicone lids", lastest_volume: 4285, evaluate_rate: "98%" };
const SHOTS = { cover: 0, uses: [1, 2, 3].map((i) => ({ img: i, what: `photo ${i}` })) };

test("clean answer + checker ok returns texts and 5 alts", async () => {
  const d = fake([good()]);
  const r = await writeCarousel(P, SHOTS, "uses", { deps: d });
  assert.equal(r.errors, undefined);
  assert.equal(r.alts.length, 5);
  assert.equal(r.texts.cover.question, EXAMPLES[0].texts.cover.question);
  assert.equal(r.texts.uses.length, 3);
  assert.deepEqual(r.tags, EXAMPLES[0].tags);
  assert.deepEqual(d.calls.map((c) => c.check), [false, true]);
});

test("a banned phrase causes one rewrite with it in the feedback", async () => {
  const bad = good(); bad.uses[0].tip = "💡 הטריק: מותחים מכל הצדדים.";
  const d = fake([bad, good()]);
  const r = await writeCarousel(P, SHOTS, "uses", { deps: d });
  assert.equal(r.errors, undefined);
  const writes = d.calls.filter((c) => !c.check);
  assert.equal(writes.length, 2);
  assert.match(textOf(writes[1].body), /rejected for:.*הטריק:/);
  assert.doesNotMatch(textOf(writes[0].body), /rejected for:/);
});

test("checker problems cause a rewrite too", async () => {
  const d = fake([good()], [{ ok: false, problems: ["use2.tip does not make sense alone"] }, { ok: true, problems: [] }]);
  const r = await writeCarousel(P, SHOTS, "uses", { deps: d });
  assert.equal(r.errors, undefined);
  assert.match(textOf(d.calls.filter((c) => !c.check)[1].body), /rejected for:.*make sense alone/);
});

test("two bad answers return errors", async () => {
  const bad = good(); bad.close.send = "חובה לשלוח 💯";
  const d = fake([bad, bad]);
  const r = await writeCarousel(P, SHOTS, "uses", { deps: d });
  assert.ok(r.errors?.length);
  assert.equal(r.texts, undefined);
});

test("wrong alts count, too many tags or a price in the line are problems", async () => {
  for (const f of [(o) => { o.alts = ["a"]; }, (o) => { o.tags = ["a", "b", "c", "d", "e", "f"]; }, (o) => { o.line = "רק 9 ₪"; },
    (o) => { o.alts[2] = "חובה לראות"; }, (o) => { o.alts[0] = "מכסה 🥗"; }, (o) => { o.alts[1] = "רק 20 שקל"; },
    (o) => { o.tags[1] = "גלו"; }, (o) => { o.tags[0] = "דילים🔥"; }, (o) => { o.tags[0] = "שני מילים"; }, (o) => { o.line = "ולא תאמינו כמה זה פשוט."; }]) {
    const bad = good(); f(bad);
    const r = await writeCarousel(P, SHOTS, "uses", { deps: fake([bad]) });
    assert.ok(r.errors?.length, JSON.stringify(bad));
  }
});

test("whole-word matching: a word that only contains a banned phrase is fine; a non-string line does not throw", async () => {
  const ok = good(); ok.line = "גלויות, צנצנות וקערות, בלי ניילון נצמד."; ok.alts[0] = "גלויות על השולחן";
  assert.equal((await writeCarousel(P, SHOTS, "uses", { deps: fake([ok]) })).errors, undefined);
  const num = good(); num.line = 5;
  const r = await writeCarousel(P, SHOTS, "uses", { deps: fake([num]) });
  assert.equal(r.line, "5");
});

test("every example passes the writer's local checks", async () => {
  for (const e of EXAMPLES) {
    const r = await writeCarousel(P, SHOTS, e.format, { deps: fake([{ ...e.texts, line: e.line, tags: e.tags, alts: ["א", "ב", "ג", "ד", "ה"] }]) });
    assert.equal(r.errors, undefined, `${e.product}: ${r.errors}`);
  }
});

test("prompts allow how-to-use know-how but forbid invented features", async () => {
  const d = fake([good()]);
  await writeCarousel(P, SHOTS, "uses", { deps: d });
  for (const c of d.calls) assert.match(textOf(c.body), /never product features, specs, compatibility, safety claims, statistics or results/);
});

test("malformed JSON is a problem, not a throw; a call failure rethrows", async () => {
  const d = { gemini: async () => ({ candidates: [{ content: { parts: [{ text: "{nope" }] } }] }) };
  assert.ok((await writeCarousel(P, SHOTS, "uses", { deps: d })).errors?.length);
  await assert.rejects(writeCarousel(P, SHOTS, "uses", { deps: { gemini: async () => { throw new Error("quota"); } } }), /quota/);
});

test("the prompt holds the first example, the photo descriptions and the feedback", async () => {
  const d = fake([good()]);
  await writeCarousel(P, SHOTS, "uses", { feedback: "earlier issue X", deps: d });
  const t = textOf(d.calls[0].body);
  assert.ok(t.includes("עדיין קונים ניילון נצמד?"));
  assert.ok(t.includes("photo 1") && t.includes("photo 3"));
  assert.ok(t.includes("earlier issue X"));
  const c = textOf(d.calls[1].body);
  assert.match(c, /make sense on its own/);
  assert.match(c, /never state a number or promise not visible in the photo or product data/);
});

test("all 5 examples pass textProblems, one per format plus a second uses", () => {
  assert.equal(EXAMPLES.length, 5);
  for (const e of EXAMPLES) {
    assert.deepEqual(textProblems(e.texts, e.format), [], e.product);
    assert.ok(e.tags.length <= 5 && e.tags.every((t) => !t.startsWith("#")));
    assert.ok(!/\p{Extended_Pictographic}|₪/u.test(e.line));
  }
  assert.deepEqual([...new Set(EXAMPLES.map((e) => e.format))].sort(), [...FORMATS].sort());
  assert.equal(EXAMPLES.filter((e) => e.format === "uses").length, 2);
});

test("mistakes format: the prompt asks for titles starting with לא, and an advice title gets a rewrite", async () => {
  const d = fake([good(), (() => { const o = good(); o.uses.forEach((u) => { u.title = `לא ${u.title}`; }); return o; })()]);
  const r = await writeCarousel(P, SHOTS, "mistakes", { deps: d });
  assert.equal(r.errors, undefined);
  const writes = d.calls.filter((c) => !c.check);
  assert.match(textOf(writes[0].body), /starts with "לא "/);
  assert.match(textOf(writes[0].body), /at most 8 words/);
  assert.match(textOf(writes[1].body), /rejected for:.*use1.title: a mistakes title starts with "לא "/);
});

test("a 9-word cover question gets a rewrite", async () => {
  const long = good(); long.cover.question = "גם אצלכם נשארות קעריות ופירות חתוכים בלי כיסוי במקרר?";
  const d = fake([long, good()]);
  assert.equal((await writeCarousel(P, SHOTS, "uses", { deps: d })).errors, undefined);
  assert.match(textOf(d.calls.filter((c) => !c.check)[1].body), /cover.question: at most 8 words/);
});
