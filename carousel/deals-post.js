// A published list carousel, posted to the deals bot's chat too, so people who come from Instagram find the products there
// (Telegram search finds the names): all the slides as one collage photo (owner request, 2026-12-20; Instagram keeps the
// carousel), then the title and a numbered affiliate link per product.
// draft: a carousel_drafts row; a hand-made list keeps its spec (title, emoji, products [{ id, name }]) in texts.
import { InputFile } from "grammy";
import { generateAffiliateLink } from "../aliexpress.js";
import { makeCollage } from "../collage.js";

const SLIDE = [360, 450]; // the slides are 4:5, so the tiles are too

export async function postCarouselToDeals(api, chatId, draft, link = generateAffiliateLink, collage = makeCollage) {
  const sp = draft?.texts;
  if (!Array.isArray(sp?.products) || !sp.products.length) return false; // the old daily carousel has no product list
  const image = await collage(draft.image_urls, { badges: false, tile: SLIDE }).catch(() => null);
  if (image) await api.sendPhoto(chatId, new InputFile(image, "panda-carousel.jpg"));
  else await api.sendMediaGroup(chatId, draft.image_urls.map((media) => ({ type: "photo", media })));
  const lines = [];
  for (const [i, p] of sp.products.entries()) {
    const url = `https://www.aliexpress.com/item/${p.id}.html`;
    lines.push(`${i + 1}. ${p.name}\n${await link(url).catch(() => url)}`);
  }
  await api.sendMessage(chatId, `${sp.emoji ?? ""} ${sp.products.length} ${sp.title}\n\n${lines.join("\n\n")}`.trim(), { link_preview_options: { is_disabled: true } });
  return true;
}
