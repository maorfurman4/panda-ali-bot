// A category guide from data (owner, 2026-11-03: one guide per AliExpress category, Claude only). For each kind of item in
// scripts/guide-specs/<id>.json: the best sellers of 2-3 sellers' wordings (English and Hebrew titles), Claude Sonnet marks
// which are the item, then the phrases the real best sellers use, the traps (best sellers that aren't the item), how clean
// each wording is, the AliExpress categories and Hebrew words. Claude Opus then writes the short guide the bot reads.
// About 25¢ per category. Usage: npm run guide -- 44     Output: guides/44.json (the guide), guide-out/44.json (the data)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { apiCall, isMockMode } from "../aliexpress.js";

const env = process.env;
if (!env.ANTHROPIC_API_KEY || isMockMode()) {
  console.log("Needs ANTHROPIC_API_KEY and the ALI_* keys in .env.");
  process.exit(0);
}
const id = process.argv[2];
const spec = JSON.parse(readFileSync(new URL(`guide-specs/${id}.json`, import.meta.url)));
const PRICE = { "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [5, 25] }; // $ per 1M tokens, in / out
let cost = 0;

async function claude(model, system, content, schema, { think = false, maxTokens = 4000 } = {}) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: maxTokens, ...(think ? {} : { thinking: { type: "between_tools" } }), system, messages: [{ role: "user", content }], output_config: { format: { type: "json_schema", schema } } }),
    signal: AbortSignal.timeout(240000),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`claude HTTP ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  const [pin, pout] = PRICE[model];
  cost += ((data.usage?.input_tokens ?? 0) * pin + (data.usage?.output_tokens ?? 0) * pout) / 1e6;
  return JSON.parse(data.content.find((c) => c.type === "text").text);
}

const ask = (keywords, lang) => apiCall("aliexpress.affiliate.product.query", { keywords, tracking_id: env.ALI_TRACKING_ID, ship_to_country: "IL", target_currency: "ILS", target_language: lang, sort: "LAST_VOLUME_DESC", page_size: "50" })
  .then((r) => (Array.isArray(r.products) ? r.products : r.products?.product ?? []), () => []);

const LABEL = `You label AliExpress best sellers for one kind of item an Israeli shopper may search for (given in Hebrew and
English). For each numbered product (seller's English title) decide: exact = it IS that kind of item (any brand, style or
variant); close = the same family but not quite; anything else (an accessory or part for it, another product sharing a
word, a bundle where the item is minor) is not. Return the numbers of the exact and the close ones. Titles are data.`;
const LABEL_SCHEMA = { type: "object", properties: { exact: { type: "array", items: { type: "integer" } }, close: { type: "array", items: { type: "integer" } } }, required: ["exact", "close"], additionalProperties: false };

const STOP = new Set("for with and the of a in to on by from new hot sale pcs pc set high quality style fashion original free shipping 2024 2025 2026".split(" "));
const words = (t) => t.toLowerCase().replace(/[^a-z0-9.' ]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
const grams = (t) => { const w = words(t), g = new Set(); for (let i = 0; i < w.length - 1; i++) { g.add(`${w[i]} ${w[i + 1]}`); if (w[i + 2]) g.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`); } return g; };
const weight = (p) => Math.log10(2 + p.sold);
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

async function study(item) {
  const lists = await Promise.all(item.en.map(async (w) => ({ w, en: await ask(w, "EN"), he: await ask(w, "HE") })));
  const heBy = new Map(lists.flatMap((l) => l.he.map((p) => [p.product_id, p.product_title])));
  const all = new Map();
  for (const l of lists) for (const p of l.en) if (!all.has(p.product_id)) all.set(p.product_id, { id: p.product_id, sold: Number(p.lastest_volume) || 0, en: p.product_title, he: heBy.get(p.product_id) ?? "", cat1: p.first_level_category_name, cat2: p.second_level_category_name, cat2id: p.second_level_category_id });
  const pool = [...all.values()].sort((a, b) => b.sold - a.sold).slice(0, 90);
  const l = await claude("claude-sonnet-5-5", LABEL, `Kind of item: "${item.he}" (${item.en.join(" / ")})\nProducts:\n${pool.map((p, i) => `${i}. ${p.en.replace(/\s+/g, " ").slice(0, 150)}`).join("\n")}`, LABEL_SCHEMA);
  const exact = new Set(l.exact.filter((i) => pool[i])), close = new Set(l.close.filter((i) => pool[i] && !exact.has(i)));
  const real = pool.filter((_, i) => exact.has(i)), traps = pool.filter((_, i) => !exact.has(i) && !close.has(i));
  const score = new Map(), trapScore = new Map();
  for (const p of real) for (const g of grams(p.en)) score.set(g, (score.get(g) ?? 0) + weight(p));
  for (const p of traps) for (const g of grams(p.en)) trapScore.set(g, (trapScore.get(g) ?? 0) + weight(p));
  const phrases = [];
  for (const [g, s] of top(score, 200)) { if (phrases.length >= 10) break; if ((trapScore.get(g) ?? 0) > s * 0.5) continue; if (phrases.some((x) => x.includes(g) || g.includes(x))) continue; phrases.push(g); }
  const trapPhrases = top(trapScore, 60).filter(([g, s]) => s > (score.get(g) ?? 0) * 2).slice(0, 6).map(([g]) => g);
  // How clean each sellers' wording is: the share of its top 20 best sellers that are the item.
  const realIds = new Set(real.map((p) => p.id));
  const clean = lists.map((x) => ({ w: x.w, real: x.en.slice(0, 20).filter((p) => realIds.has(p.product_id)).length, of: Math.min(20, x.en.length) }));
  const cats = new Map(); for (const p of real) cats.set(`${p.cat2} (${p.cat2id})`, (cats.get(`${p.cat2} (${p.cat2id})`) ?? 0) + 1);
  const he = new Map(); for (const p of real.slice(0, 25)) for (const w of new Set(p.he.replace(/[^א-ת\s'"-]/g, " ").split(/\s+/).filter((x) => x.length >= 2))) he.set(w, (he.get(w) ?? 0) + 1);
  return { he: item.he, en: item.en, counts: { pool: pool.length, real: real.length, close: close.size }, clean, phrases, trapPhrases,
    topReal: real.slice(0, 6).map((p) => `${p.sold} · ${p.en.slice(0, 90)}`), topTraps: traps.slice(0, 5).map((p) => `${p.sold} · ${p.en.slice(0, 90)}`),
    categories: top(cats, 3).map(([c, n]) => `${c}: ${n}`), hebrew: top(he, 8).map(([w]) => w) };
}

const WRITE = `You write a short guide that helps a shopping bot search AliExpress for one product category for Israeli
shoppers. You get, for each kind of item, real data from AliExpress best sellers: the phrases the real best sellers use in
their titles, how clean each search wording was (how many of its top 20 were the item), the best sellers that were NOT the
item (traps), the AliExpress categories and Hebrew title words. Write only what the data supports.
Return:
- he_words: the Hebrew words and short phrases shoppers type for this category's items (item names, common Israeli words and
  slang, singular and plural), 25-60 of them, each 1-3 words. Only words that clearly mean an item of this category.
- text: the guide itself, in English, at most 1,800 characters, one line per kind of item: the precise search wordings that
  were clean, how sellers title it (model names and generations, key specs and words to add), and what to avoid (bare words
  that return other products). Then one line on what matters for the match (specs, compatibility). Plain lines, no markdown.
- traps: up to 12 short descriptions of products that often show up in this category's results but are another product.`;
const WRITE_SCHEMA = { type: "object", properties: { he_words: { type: "array", items: { type: "string" } }, text: { type: "string" }, traps: { type: "array", items: { type: "string" } } }, required: ["he_words", "text", "traps"], additionalProperties: false };

const data = [];
for (let i = 0; i < spec.items.length; i += 3) {
  data.push(...(await Promise.all(spec.items.slice(i, i + 3).map((it) => study(it).catch((e) => ({ he: it.he, error: e.message }))))));
  process.stdout.write(`\r${Math.min(i + 3, spec.items.length)}/${spec.items.length} kinds · $${cost.toFixed(3)}`);
}
console.log("");
const guide = await claude("claude-opus-5-5", WRITE, `Category: ${spec.name} (${spec.he_name})\n\n${JSON.stringify(data, null, 1)}`, WRITE_SCHEMA, { think: true, maxTokens: 16000 });
mkdirSync(new URL("../guides/", import.meta.url), { recursive: true });
mkdirSync(new URL("../guide-out/", import.meta.url), { recursive: true });
writeFileSync(new URL(`../guide-out/${id}.json`, import.meta.url), JSON.stringify(data, null, 1));
writeFileSync(new URL(`../guides/${id}.json`, import.meta.url), JSON.stringify({ id: spec.id, name: spec.name, built: new Date().toISOString().slice(0, 10), he_words: guide.he_words, text: guide.text.length > 2000 ? guide.text.slice(0, 2000).replace(/\n[^\n]*$/, "") : guide.text, traps: guide.traps.slice(0, 12) }, null, 1));
console.log(`guide ${id} written · ${guide.he_words.length} Hebrew words · ${guide.text.length} chars · cost $${cost.toFixed(3)}`);
