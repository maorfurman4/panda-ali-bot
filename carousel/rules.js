import { lookalikeBrand } from "../format.js";

export const FORMATS = ["uses", "beforeAfter", "mistakes", "inBox"];
export const formatFor = (day) => FORMATS[day % FORMATS.length];

const MIN_SOLD = 1000;
const MIN_RATING = 95;

// Same gate as the reels' weakness(), minus the seller video. Returns why the product fails, or null.
export function carouselWeakness(p) {
  if (!(Number(p.lastest_volume) >= MIN_SOLD)) return `sold ${p.lastest_volume ?? "?"}`;
  if (!(parseFloat(p.evaluate_rate) >= MIN_RATING)) return `rating ${p.evaluate_rate ?? "?"}`;
  if (lookalikeBrand(p.product_title ?? "")) return "look-alike brand";
  return null;
}

export const BANNED = ["הטריק:", "למה זה עובד", "תמיד יש", "גלו", "משנה את חוקי המשחק", "חובה", "לא תאמינו", "ניחשתם"];

// shortcut: one emoji = one pictographic plus optional VS16/ZWJ joins; skin-tone modifiers are not handled.
const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;
const emojis = (s) => s.replace(/️/g, "").match(EMOJI) ?? [];
const TIP = "💡 ";

// A banned phrase counts only as a whole word: an optional one-letter prefix (ו/ה/ש/ל/ב) before, no Hebrew letter after.
const BANNED_RE = BANNED.map((b) => [b, new RegExp(`(?<![א-ת])[והשלב]?${b}(?![א-ת])`)]);
const MIN_USES = 3;

// Banned (whole word), price and emoji problems of one free-text field: the caption line, a tag, an alt text.
export function plainProblems(label, s) {
  const out = BANNED_RE.filter(([, re]) => re.test(s)).map(([b]) => `${label}: banned "${b}"`);
  if (/₪|שקל/.test(s)) out.push(`${label}: price`);
  if (emojis(s).length) out.push(`${label}: emoji`);
  return out;
}

export const MAX_COVER_WORDS = 8;

// format "mistakes": each use title names the thing not to do, so it starts with "לא ".
export function textProblems({ cover, uses, close } = {}, format) {
  const out = [];
  const str = (x) => String(x ?? "").trim();
  const check = (label, s) => {
    for (const [b, re] of BANNED_RE) if (re.test(s)) out.push(`${label}: banned "${b}"`);
    if (/₪|שקל/.test(s)) out.push(`${label}: price`);
    return emojis(s).length;
  };
  const plain = (label, s) => {
    if (!s) return out.push(`${label}: empty`);
    if (check(label, s)) out.push(`${label}: emoji`);
  };
  plain("cover.question", str(cover?.question));
  const words = str(cover?.question).split(/\s+/).filter(Boolean).length;
  if (words > MAX_COVER_WORDS) out.push(`cover.question: at most ${MAX_COVER_WORDS} words, has ${words}`);
  plain("cover.name", str(cover?.name));
  plain("close.send", str(close?.send));
  const list = Array.isArray(uses) ? uses : [];
  if (list.length < MIN_USES) out.push(`uses: needs at least ${MIN_USES}, has ${list.length}`);
  list.forEach((u, i) => {
    const n = `use${i + 1}`, title = str(u?.title), tip = str(u?.tip);
    if (!title) out.push(`${n}.title: empty`);
    else if (format === "mistakes" && !title.startsWith("לא ")) out.push(`${n}.title: a mistakes title starts with "לא "`);
    else if (check(`${n}.title`, title) !== 1) out.push(`${n}.title: needs exactly one emoji, has ${emojis(title).length}`);
    if (!tip) return out.push(`${n}.tip: empty`);
    if (!tip.startsWith(TIP)) out.push(`${n}.tip: must start with "${TIP}"`);
    plain(`${n}.tip`, tip.startsWith(TIP) ? tip.slice(TIP.length) : tip);
  });
  return out;
}

const TEASERS = ["חכו לשני", "את הבא לא תנחשו", "האחרון הכי שימושי", "עוד דבר אחד"];
// Positional, not rotated (controller ruling 2026-12-15): slide 1 gets the first; day is ignored.
export const teasers = (_day) => [...TEASERS];

export function caption({ line, tags }) {
  if (tags.length > 5) throw new Error(`caption: ${tags.length} hashtags, max 5`);
  return [line, "הקישור לערוץ הדילים בביו", tags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ")].filter(Boolean).join("\n\n");
}
