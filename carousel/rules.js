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

export function textProblems({ cover, uses, close }) {
  const out = [];
  const check = (label, s) => {
    for (const b of BANNED) if (s.includes(b)) out.push(`${label}: banned "${b}"`);
    if (/₪|שקל/.test(s)) out.push(`${label}: price`);
    return emojis(s).length;
  };
  const plain = (label, s) => check(label, s) && out.push(`${label}: emoji`);
  for (const [k, v] of Object.entries(cover ?? {})) plain(`cover.${k}`, String(v));
  for (const [k, v] of Object.entries(close ?? {})) plain(`close.${k}`, String(v));
  (uses ?? []).forEach((u, i) => {
    const n = check(`use${i + 1}.title`, u.title);
    if (n !== 1) out.push(`use${i + 1}.title: needs exactly one emoji, has ${n}`);
    const tip = String(u.tip);
    if (!tip.startsWith(TIP)) out.push(`use${i + 1}.tip: must start with "${TIP}"`);
    plain(`use${i + 1}.tip`, tip.startsWith(TIP) ? tip.slice(TIP.length) : tip);
  });
  return out;
}

const TEASERS = ["חכו לשני", "את הבא לא תנחשו", "האחרון הכי שימושי", "עוד דבר אחד"];
export const teasers = (day) => TEASERS.map((_, i) => TEASERS[(day + i) % TEASERS.length]);

export function caption({ line, tags }) {
  if (tags.length > 5) throw new Error(`caption: ${tags.length} hashtags, max 5`);
  return [line, "הקישור לערוץ הדילים בביו", tags.join(" ")].filter(Boolean).join("\n\n");
}
