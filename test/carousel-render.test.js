import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { slidesHtml } from "../carousel/template.js";
import { renderSlides } from "../carousel/render.js";

const fx = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const spec = {
  texts: {
    cover: { question: "עדיין קונים ניילון נצמד?", name: "מכסי סיליקון <נמתחים>" },
    uses: [
      { title: "הסלט של אתמול 🥗", tip: "💡 מותחים & לוחצים." },
      { title: "חצי אבטיח 🍉", tip: "💡 החתך לא נחשף." },
      { title: "צנצנת פתוחה 🍊", tip: "💡 יש בסט 6 גדלים." },
    ],
    close: { send: "שלחו למי שעדיין קונה" },
  },
  teasers: ["חכו לשני", "את הבא לא תנחשו", "האחרון הכי שימושי", "עוד דבר אחד"],
  trust: { sold: "4,285", rating: 98 },
  images: { cover: fx("cover.jpg"), uses: [fx("salad.jpg"), fx("melon.jpg"), fx("jars.jpg")] },
};

test("slidesHtml: five slides, cover and close content", () => {
  const s = slidesHtml(spec);
  assert.equal(s.length, 5);
  assert.ok(s[0].includes("הכירו את") && s[0].includes("4,285 כבר קנו · 98% מרוצים"));
  assert.ok(s.every((h) => !h.includes("1/5") && !h.includes('class="dots"') && !h.includes("class=dots")));
  assert.ok(s[4].includes("הקישור לערוץ הדילים נמצא בביו") || s[4].includes("הקישור לערוץ הדילים<br>נמצא בביו"));
  for (const t of spec.teasers) assert.ok(!s[4].includes(t));
  assert.ok(s[0].includes("חכו לשני") && s[3].includes("עוד דבר אחד"));
});

test("slidesHtml: the cover badge and peek sit in the photo block after the text, not at a fixed spot", () => {
  const c = slidesHtml(spec)[0];
  const shot = c.indexOf("class=shot");
  assert.ok(shot > c.indexOf("מרוצים") && c.indexOf("panda-thumb.png", shot) > shot);
  assert.ok(c.indexOf("melon.jpg") < 0 && c.indexOf("salad.jpg") > shot); // the peek is slide 2's photo, inside the block
});

test("slidesHtml: escapes text", () => {
  const all = slidesHtml(spec).join("");
  assert.ok(all.includes("&lt;נמתחים&gt;") && all.includes("&amp;"));
  assert.ok(!all.includes("<נמתחים>"));
});

test("slidesHtml: sizes circles only when given", () => {
  assert.ok(!slidesHtml(spec)[3].includes("ס״מ"));
  assert.ok(slidesHtml({ ...spec, sizes: [{ cm: 5.5, px: 55 }, { cm: 8, px: 80 }] })[3].includes("5.5 ס״מ"));
});

const chrome = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((c) => c && fs.existsSync(c));
test("renderSlides: five 1080x1350 jpgs", { skip: !chrome, timeout: 120000 }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "car-"));
  const files = await renderSlides(spec, out, { chrome });
  assert.equal(files.length, 5);
  for (const f of files) {
    const m = await sharp(f).metadata();
    assert.deepEqual(fs.readdirSync(out).sort(), [1, 2, 3, 4, 5].map((n) => `slide${n}.jpg`));
    assert.deepEqual([m.format, m.width, m.height], ["jpeg", 1080, 1350]);
  }
});

test("slidesHtml: throws with fewer than 3 uses; close headline highlighted", () => {
  assert.throws(() => slidesHtml({ ...spec, texts: { ...spec.texts, uses: spec.texts.uses.slice(0, 2) } }));
  assert.ok(slidesHtml(spec)[4].includes("<mark>"));
});
