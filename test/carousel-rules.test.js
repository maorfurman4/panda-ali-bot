import { test } from "node:test";
import assert from "node:assert/strict";
import { FORMATS, formatFor, carouselWeakness, textProblems, teasers, caption } from "../carousel/rules.js";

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
  const bad = (f) => { const t = clean(); f(t); return textProblems(t).length > 0; };
  assert.ok(bad((t) => (t.uses[0].tip = "💡 הטריק: מותחים")));
  assert.ok(bad((t) => (t.uses[0].tip = "💡 10 ₪")));
  assert.ok(bad((t) => (t.uses[0].tip = "💡 עולה 10 שקל")));
  assert.ok(bad((t) => (t.uses[0].title = "בלי אימוג'י")));
  assert.ok(bad((t) => (t.uses[0].title = "שניים 🥗🍉")));
  assert.ok(bad((t) => (t.uses[0].tip = "מותחים")));
  assert.ok(bad((t) => (t.uses[0].tip = "💡 עוד 🔖")));
  assert.ok(bad((t) => (t.close.send = "עוד דבר 🔖")));
});

test("teasers rotate, 4 items", () => {
  assert.equal(teasers(0).length, 4);
  assert.notDeepEqual(teasers(0), teasers(1));
});

test("caption", () => {
  assert.match(caption({ line: "מכסי סיליקון", tags: ["#a"] }), /הקישור לערוץ הדילים בביו/);
  assert.throws(() => caption({ line: "x", tags: ["#1", "#2", "#3", "#4", "#5", "#6"] }));
});
