import { test } from "node:test";
import assert from "node:assert/strict";
import { FORMATS, formatFor, carouselWeakness, textProblems, teasers, caption, plainProblems } from "../carousel/rules.js";

const clean = () => ({
  cover: { question: "עדיין קונים ניילון נצמד?", name: "מכסי הסיליקון הנמתחים" },
  uses: [
    { title: "הסלט של אתמול, בלי ניילון נצמד 🥗", tip: "💡 מותחים מכל הצדדים ולוחצים באמצע. המכסה נצמד לקערה ולא זז." },
    { title: "חצי אבטיח שלא מתייבש 🍉", tip: "💡 החתך לא נחשף לאוויר, אז הוא לא מתייבש ולא תופס ריחות של המקרר." },
    { title: "חצי תפוז, כוס, צנצנת פתוחה 🍊", tip: "💡 יש בסט 6 גדלים, מכוס אספרסו ועד קערת סלט." },
  ],
  close: { send: "שלחו למי שעדיין קונה ניילון נצמד" },
});

test("formatFor rotates", () => {
  assert.equal(formatFor(0), "uses");
  assert.equal(formatFor(5), "beforeAfter");
  assert.equal(FORMATS.length, 4);
});

test("carouselWeakness gate", () => {
  assert.match(carouselWeakness({ lastest_volume: 999, evaluate_rate: "98%" }), /sold/);
  assert.match(carouselWeakness({ lastest_volume: 5000, evaluate_rate: "90%" }), /rating/);
  assert.equal(carouselWeakness({ lastest_volume: 4285, evaluate_rate: "98.1%", product_title: "silicone lids" }), null);
});

test("textProblems", () => {
  assert.deepEqual(textProblems(clean()), []);
  const probs = (f) => { const t = clean(); f(t); return textProblems(t); };
  const has = (f, re) => assert.ok(probs(f).some((m) => re.test(m)), `${re} in ${JSON.stringify(probs(f))}`);
  has((t) => (t.uses[0].tip = "💡 הטריק: מותחים"), /use1\.tip: banned "הטריק:"/);
  has((t) => (t.uses[0].tip = "💡 10 ₪"), /use1\.tip: price/);
  has((t) => (t.uses[0].tip = "💡 עולה 10 שקל"), /use1\.tip: price/);
  has((t) => (t.uses[0].title = "בלי אימוג'י"), /use1\.title: needs exactly one emoji, has 0/);
  has((t) => (t.uses[0].title = "שניים 🥗🍉"), /use1\.title: needs exactly one emoji, has 2/);
  has((t) => (t.uses[0].tip = "מותחים"), /use1\.tip: must start/);
  has((t) => (t.uses[0].tip = "💡 עוד 🔖"), /use1\.tip: emoji/);
  has((t) => (t.close.send = "עוד דבר 🔖"), /close\.send: emoji/);
  has((t) => (t.cover.question = "גלו מה קורה?"), /cover\.question: banned "גלו"/);
  has((t) => (t.cover.name = "מכסים 🥗"), /cover\.name: emoji/);
});

test("textProblems: bad input does not throw, structure is checked", () => {
  const has = (f, re) => { const t = clean(); f(t); assert.ok(textProblems(t).some((m) => re.test(m)), String(re)); };
  has((t) => delete t.uses[0].title, /use1\.title: empty/);
  has((t) => (t.uses[1].tip = 5), /use2\.tip: must start/);
  has((t) => (t.uses[0].tip = null), /use1\.tip: empty/);
  has((t) => (t.uses.length = 2), /uses: needs at least 3/);
  has((t) => (t.cover.question = ""), /cover\.question: empty/);
  has((t) => delete t.cover.name, /cover\.name: empty/);
  has((t) => (t.close = {}), /close\.send: empty/);
  assert.ok(textProblems({}).length > 0);
  assert.ok(textProblems().length > 0);
});

test("textProblems: banned phrases match words, not substrings", () => {
  const ok = (s) => { const t = clean(); t.cover.question = s; return textProblems(t); };
  assert.deepEqual(ok("בלי גלוטן"), []);
  assert.deepEqual(ok("שלחו גלויה"), []);
  for (const s of ["גלו עכשיו", "ולכן גלו", "שגלו", "אל תגלו", "זה חובה."]) {
    const want = s === "אל תגלו" ? 0 : 1; // תגלו has a prefix that is not a single allowed letter
    assert.equal(ok(s).filter((m) => /banned/.test(m)).length, want, s);
  }
});

test("teasers are positional: the same fixed order every day", () => {
  const want = ["חכו לשני", "את הבא לא תנחשו", "האחרון הכי שימושי", "עוד דבר אחד"];
  assert.deepEqual(teasers(0), want);
  assert.deepEqual(teasers(7), want);
});

test("cover question: at most 8 words", () => {
  const t = clean();
  assert.deepEqual(textProblems(t), []);
  t.cover.question = "גם אצלכם נשארות קעריות ופירות חתוכים בלי כיסוי במקרר?"; // 9 words, the real run
  assert.ok(textProblems(t).some((m) => /cover.question: at most 8 words, has 9/.test(m)));
});

test("mistakes format: every use title starts with לא", () => {
  const t = clean();
  assert.ok(textProblems(t, "mistakes").filter((m) => /starts with "לא "/.test(m)).length === 3);
  t.uses.forEach((u) => { u.title = `לא ${u.title}`; });
  assert.deepEqual(textProblems(t, "mistakes"), []);
  assert.deepEqual(textProblems(clean(), "uses"), []);
});

test("caption", () => {
  assert.match(caption({ line: "מכסי סיליקון", tags: ["#a"] }), /הקישור לערוץ הדילים בביו/);
  assert.throws(() => caption({ line: "x", tags: ["#1", "#2", "#3", "#4", "#5", "#6"] }));
  assert.match(caption({ line: "x", tags: ["דילים", "#עליאקספרס"] }), /\n#דילים #עליאקספרס$/);
});

test("plainProblems: whole-word banned, price, emoji", () => {
  assert.deepEqual(plainProblems("line", "מכסים לכל קערה"), []);
  assert.deepEqual(plainProblems("line", "וגלו עוד"), ['line: banned "גלו"']);
  assert.deepEqual(plainProblems("line", "גלויות"), []);
  assert.deepEqual(plainProblems("alt", "רק 9 ₪ 🔥"), ["alt: price", "alt: emoji"]);
});
