// A published list carousel, posted to the deals bot's chat too, so people who come from Instagram find the products there
// (Telegram search finds the names): the cover and product slides as one collage photo (owner request, 2026-12-20; Instagram keeps the
// carousel), then the title and a numbered affiliate link per product.
// draft: a carousel_drafts row; a hand-made list keeps its spec (title, emoji, products [{ id, name }]) in texts.
import { InputFile } from "grammy";
import { generateAffiliateLink } from "../aliexpress.js";
import { makeCollage } from "../collage.js";

const SLIDE = [360, 450]; // the slides are 4:5, so the tiles are too
const CAPTION_MAX = 1024; // Telegram's photo caption limit

export async function postCarouselToDeals(api, chatId, draft, link = generateAffiliateLink, collage = makeCollage) {
  const sp = draft?.texts;
  if (!Array.isArray(sp?.products) || !sp.products.length) return false; // the old daily carousel has no product list
  const lines = [];
  for (const [i, p] of sp.products.entries()) {
    const url = `https://www.aliexpress.com/item/${p.id}.html`;
    lines.push(`${i + 1}. ${p.name}\n${await link(url).catch(() => url)}`);
  }
  const text = `${sp.emoji ?? ""} ${sp.products.length} ${sp.title}\n\n${lines.join("\n\n")}`.trim();
  // The cover and one slide per product: the closing "links in bio" slide is for Instagram, here the links follow.
  const slides = draft.image_urls.slice(0, sp.products.length + 1);
  const image = await collage(slides, { badges: false, tile: SLIDE }).catch(() => null);
  // One message, the collage with the links under it (owner request, 2026-12-20), when they fit Telegram's caption limit.
  const one = image && text.length <= CAPTION_MAX;
  if (image) await api.sendPhoto(chatId, new InputFile(image, "panda-carousel.jpg"), one ? { caption: text } : {});
  if (one) return true;
  if (!image) await api.sendMediaGroup(chatId, slides.map((media) => ({ type: "photo", media })));
  await api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true } });
  return true;
}
