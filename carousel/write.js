import { readFileSync } from "node:fs";
import { geminiAny, SCRIPT_MODELS } from "../reel-style3.js";
import { textProblems, plainProblems, BANNED } from "./rules.js";

const EXAMPLES = JSON.parse(readFileSync(new URL("./examples.json", import.meta.url)));

const MEANING = {
  uses: "3 different everyday uses. Each use slide title names one use.",
  beforeAfter: "a before and an after, plus 3 uses. The cover asks about the 'before' problem; each use slide title names one use.",
  mistakes: '3 common mistakes people make with it. Each use slide title names the thing NOT to do and starts with "לא " (e.g. "לא מותחים על קערה רטובה 🥗"); its tip gives the right way, never the mistake again.',
  inBox: "what comes in the box. Each use slide title names one part and what it is for; its tip says how to use that part well.",
};

const RULES = `Writing rules (Hebrew, for an Israeli Instagram audience):
- Voice: a friend recommending a product. Factual, NO humor. Always plural address (קונים, שלחו, שמרו). Plain, natural, grammatically correct modern Hebrew (e.g. "את הבא לא תנחשו", never "ניחשתם").
- Every line must make sense on its own. No line may refer to something not said in it (like "עושים את אותה עבודה").
- Never state a number or promise not visible in the photo or product data.
- Tips may add general how-to-use know-how (how to apply, clean, store or place it), but never product features, specs, compatibility, safety claims, statistics or results not visible in the photo or given in the product data.
- Cover: "question" is a question or a problem only, at most 8 words; "name" is the product name (shown as "הכירו את <name>."). The cover never says what the product does, never a use, never an explanation.
- Each use slide: "title" ends with exactly one emoji; "tip" starts with "💡 " and gives one real, non-obvious how-to-use tip about that slide's title subject.
- No emoji anywhere else: not in the cover, the close, the caption line, the hashtags or the alt texts.
- No price anywhere.
- Banned phrases: ${BANNED.map((b) => `"${b}"`).join(", ")}. Also avoid AI-sounding labels and clichés.
- "close.send" starts with "שלחו למי ש".
- "line": one caption sentence about the product, not repeating the slides and not a label. "tags": at most 5 Hebrew hashtags, one word each, without "#".
- "alts": exactly 5 short Hebrew descriptions of the 5 slides (cover, 3 use slides, close), for screen readers.`;

const SCHEMA = {
  type: "object",
  properties: {
    cover: { type: "object", properties: { question: { type: "string" }, name: { type: "string" } }, required: ["question", "name"] },
    uses: { type: "array", items: { type: "object", properties: { title: { type: "string" }, tip: { type: "string" } }, required: ["title", "tip"] } },
    close: { type: "object", properties: { send: { type: "string" } }, required: ["send"] },
    line: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    alts: { type: "array", items: { type: "string" } },
  },
  required: ["cover", "uses", "close", "line", "tags", "alts"],
};
const CHECK_SCHEMA = { type: "object", properties: { ok: { type: "boolean" }, problems: { type: "array", items: { type: "string" } } }, required: ["ok", "problems"] };

const facts = (p, shots, format) => [
  `Product: ${p.product_title ?? ""}. Sold: ${p.lastest_volume ?? "?"}. Positive ratings: ${p.evaluate_rate ?? "?"}.`,
  `Format: ${format} = ${MEANING[format] ?? MEANING.uses}`,
  ...(shots.before !== undefined ? ["The carousel also shows a before photo and an after photo of the product in use."] : []),
  `The use slides, in order, show these photos: ${shots.uses.map((u, i) => `slide ${i + 1}: ${u.what}`).join("; ")}. Write each use slide to match its photo.`,
].join("\n");

const writePrompt = (p, shots, format, examples, feedback) => `You write the Hebrew texts for a 5-slide Instagram carousel about one AliExpress product: a cover, ${shots.uses.length} use slides, and a closing slide.
${facts(p, shots, format)}

${RULES}

Copy the voice of these approved carousels exactly (JSON):
${JSON.stringify(examples.map(({ format, texts, line, tags }) => ({ format, texts, line, tags })))}
${feedback ? `\nAn earlier answer was rejected for: ${feedback}. Write it again with these fixed.` : ""}
Answer JSON: {"cover": {"question", "name"}, "uses": [{"title", "tip"}] (exactly ${shots.uses.length}), "close": {"send"}, "line", "tags", "alts"}.`;

const checkPrompt = (p, shots, format, out) => `You check the Hebrew texts of an Instagram carousel before it is published. Be strict.
${facts(p, shots, format)}

${RULES}
In particular: every line must make sense on its own, and never state a number or promise not visible in the photo or product data. Tips may give general how-to-use know-how, but flag any product feature, spec, compatibility, safety claim, statistic or result that is not visible in the photo or given in the product data. Flag a tip that is not about its own slide's title. Also check the Hebrew grammar and that it sounds natural.

Texts (JSON):
${JSON.stringify(out)}

Answer JSON {"ok": boolean, "problems": [short English description of each problem, quoting the Hebrew]}. ok is true only when there are no problems.`;

const parse = (j) => { try { return JSON.parse(j.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") || "null"); } catch { return null; } };

// Checks the parts textProblems does not: use count, caption line, tags, alts.
function localProblems(o, nUses, format) {
  if (!o || typeof o !== "object") return ["answer was not valid JSON"];
  const out = textProblems(o, format);
  if (Array.isArray(o.uses) && o.uses.length !== nUses) out.push(`uses: needs exactly ${nUses}, has ${o.uses.length}`);
  const line = String(o.line ?? "").trim();
  if (!line) out.push("line: empty");
  out.push(...plainProblems("line", line));
  const tags = Array.isArray(o.tags) ? o.tags : [];
  if (!tags.length || tags.length > 5) out.push(`tags: needs 1 to 5, has ${tags.length}`);
  tags.forEach((t, i) => {
    const s = String(t ?? "").trim();
    if (!s || /\s/.test(s)) out.push(`tag${i + 1}: needs one word`);
    out.push(...plainProblems(`tag${i + 1}`, s));
  });
  const alts = Array.isArray(o.alts) ? o.alts : [];
  if (alts.length !== 5) out.push(`alts: needs 5, has ${alts.length}`);
  alts.forEach((a, i) => {
    const s = String(a ?? "").trim();
    if (!s) out.push(`alt${i + 1}: empty`);
    out.push(...plainProblems(`alt${i + 1}`, s));
  });
  return out;
}

// One write, then a checker call; any problem gets one rewrite with the problems as feedback. A Gemini call failure
// (quota) rethrows: the caller skips the day. deps.gemini replaces geminiAny (tests).
export async function writeCarousel(p, shots, format, { examples = EXAMPLES, feedback, deps = {} } = {}) {
  const ask = (text, schema, temperature) => (deps.gemini ?? geminiAny)(SCRIPT_MODELS, { contents: [{ parts: [{ text }] }], generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature } }, deps).then(parse);
  let problems = [];
  for (let tries = 1; tries <= 2; tries++) {
    const fb = [feedback, ...problems].filter(Boolean).join("; ");
    const o = await ask(writePrompt(p, shots, format, examples, fb), SCHEMA, 0.7);
    problems = localProblems(o, shots.uses.length, format);
    if (!problems.length) {
      const c = await ask(checkPrompt(p, shots, format, o), CHECK_SCHEMA, 0.1);
      if (!c || typeof c.ok !== "boolean") problems = ["checker: no valid answer"];
      else if (!c.ok || c.problems?.length) problems = (c.problems?.length ? c.problems : ["checker: not ok"]).map((x) => `checker: ${x}`);
    }
    if (!problems.length) return { texts: { cover: o.cover, uses: o.uses, close: o.close }, line: String(o.line).trim(), tags: o.tags.map((t) => String(t).trim()), alts: o.alts };
    deps.log?.(`carousel write try ${tries} rejected: ${problems.join("; ")}`);
  }
  return { errors: problems };
}
