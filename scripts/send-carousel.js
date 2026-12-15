// Sends one hand-made list carousel to the owner in the reels approval bot, with the same publish / skip buttons
// (cpub#<id>, cskip#<id>) the server already handles: slides go to the public "carousels" bucket, a draft row to
// carousel_drafts, then the album, the caption with the buttons, and the channel post (numbered affiliate links) to copy.
// usage: node --env-file=.env scripts/send-carousel.js <theme dir: spec.json + out/slideN.jpg> [label]
// needs REELS_BOT_TOKEN, ADMIN_USER_ID (or DEALS_OWNER_ID), SUPABASE_URL + SUPABASE_SERVICE_KEY, ALI_* for the links.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Api, InputFile, InputMediaBuilder } from "grammy";
import { carouselStore } from "../carousel/store.js";
import { generateAffiliateLink } from "../aliexpress.js";

const [dir, label = ""] = process.argv.slice(2);
if (!dir) { console.error("usage: send-carousel.js <theme dir> [label]"); process.exit(1); }
const sp = JSON.parse(readFileSync(join(dir, "spec.json"), "utf8"));
const title = `${sp.products.length} ${sp.title}`;
const slides = readdirSync(join(dir, "out")).filter((f) => /^slide\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5))).map((f) => join(dir, "out", f));
if (slides.length !== sp.products.length + 2) throw new Error(`expected ${sp.products.length + 2} slides, found ${slides.length}: render first`);

const caption = `${title} ${sp.emoji}\nהקישורים לכל המוצרים בערוץ, הקישור בביו.\n${sp.tags ?? "#עליאקספרס #דילים #פנדהדילים"}`;
const alts = [title, ...sp.products.map((p) => `${p.name}: ${p.line}`), "כל הקישורים למוצרים נמצאים בביו"];
const store = carouselStore();
const image_urls = await store.uploadImages(`list-${Date.now()}`, slides);
const { id } = await store.saveDraft({ product_id: `list:${sp.title}`, texts: sp, caption, alts, image_urls });

const api = new Api(process.env.REELS_BOT_TOKEN), owner = process.env.DEALS_OWNER_ID || process.env.ADMIN_USER_ID;
await api.sendMediaGroup(owner, slides.map((f, i) => InputMediaBuilder.photo(new InputFile(f, `slide${i + 1}.jpg`))));
const sent = await api.sendMessage(owner, `🖼 ${label ? `${label}: ` : ""}${caption}`, { reply_markup: { inline_keyboard: [[{ text: "✅ לפרסם", callback_data: `cpub#${id}` }, { text: "⏭ לדלג", callback_data: `cskip#${id}` }]] } });
await store.setPreview(id, sent.message_id).catch((e) => console.error(`setPreview: ${e.message}`));

const links = [];
for (const [i, p] of sp.products.entries()) {
  const url = `https://www.aliexpress.com/item/${p.id}.html`;
  links.push(`${i + 1}. ${p.name}\n${await generateAffiliateLink(url).catch(() => url)}`);
}
await api.sendMessage(owner, `📢 הודעה לערוץ (להעתקה ביום הפרסום):\n\n${sp.emoji} ${title}\n\n${links.join("\n\n")}`, { link_preview_options: { is_disabled: true } });
console.log(`sent draft ${id}: ${title}`);
