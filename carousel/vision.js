import sharp from "sharp";
import { geminiAny, SCRIPT_MODELS } from "../reel-style3.js";
import { FORMATS } from "./rules.js";

const MIN_SHORT_SIDE = 600;
const MEANING = {
  uses: "3 different everyday uses, each with a photo that shows that use",
  beforeAfter: "a before photo and an after photo, plus 3 uses",
  mistakes: "3 common mistakes people make with it",
  inBox: "what comes in the box",
};
const SCHEMA = {
  type: "object",
  properties: {
    cover: { type: "integer" }, before: { type: "integer" }, after: { type: "integer" },
    uses: { type: "array", items: { type: "object", properties: { img: { type: "integer" }, what: { type: "string" } }, required: ["img", "what"] } },
  },
  required: ["cover", "uses"],
};

const prompt = (p, n, format) => `You choose photos for an Instagram carousel about this AliExpress product: ${p.product_title ?? ""}.
Photos are numbered 0 to ${n - 1}. Carousel format: ${format} = ${MEANING[format]}.
Answer JSON: "cover" = the best clean photo of the product itself; "uses" = the photos for the slides, in order, each {"img": number, "what": short English description of what the photo shows}${format === "beforeAfter" ? '; "before" and "after" = the photo numbers of the before and the after' : ""}.
Rules: only pick a photo that clearly shows the use. Ignore photos that are mostly text, size charts, or seller banners. Use each photo once. Give at least 3 uses if the photos allow it, otherwise as many as clearly fit.`;

// images: [{url, jpeg, w, h}]. deps.gemini replaces geminiAny (tests).
export async function pickShots(p, images, format, deps = {}) {
  if (!FORMATS.includes(format)) throw new Error(`unknown carousel format: ${format}`);
  // an unreadable image is dropped from the prompt but keeps its index
  const small = await Promise.all(images.map((im) => sharp(im.jpeg).resize({ width: 384 }).jpeg().toBuffer().catch(() => null)));
  if (!small.some(Boolean)) return { reject: "no readable images" };
  const ask = async (fmt) => {
    const parts = [{ text: prompt(p, images.length, fmt) }, ...small.flatMap((b, i) => !b ? [] : [{ text: `photo ${i}` }, { inlineData: { mimeType: "image/jpeg", data: b.toString("base64") } }])];
    const j = await (deps.gemini ?? geminiAny)(SCRIPT_MODELS, { contents: [{ parts }], generationConfig: { responseMimeType: "application/json", responseJsonSchema: SCHEMA, temperature: 0.2 } }, deps);
    let out;
    try { out = JSON.parse(j.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") || "null"); } catch { out = null; }
    if (!out || typeof out !== "object") return { bad: true };
    const ok = (i) => Number.isInteger(i) && small[i] && images[i] && Math.min(images[i].w, images[i].h) >= MIN_SHORT_SIDE;
    const seen = new Set();
    const uses = (out.uses ?? []).filter((u) => ok(u.img) && !seen.has(u.img) && seen.add(u.img)).slice(0, 3).map((u) => ({ img: u.img, what: String(u.what ?? "") }));
    const res = { cover: ok(out.cover) ? out.cover : uses[0]?.img, uses };
    if (fmt !== "uses" && ok(out.before) && ok(out.after) && out.before !== out.after && !uses.some((u) => u.img === out.before || u.img === out.after)) Object.assign(res, { before: out.before, after: out.after });
    return res;
  };
  let used = format; // the format the shots fit: "uses" after a fallback, so the writer writes uses
  let r = await ask(format);
  if (r.bad) return { reject: "Gemini answer was not valid JSON" };
  if (format !== "uses" && (r.uses.length < 3 || (format === "beforeAfter" && r.before === undefined))) { r = await ask(used = "uses"); if (r.bad) return { reject: "Gemini answer was not valid JSON" }; }
  return r.uses.length < 3 ? { reject: `fewer than 3 usable uses (${r.uses.length})` } : { ...r, format: used };
}
