// Picks today's Instagram post and appends it to instagram/posts.json (the daily GitHub Action commits the file).
// Usage: npm run ig:pick                 append today's post
//        npm run ig:preview              nothing is saved: slides go to instagram/preview/, the caption is printed
//        npm run ig:preview -- 2026-11-02   preview another day's theme
import { mkdirSync, writeFileSync } from "node:fs";
import { searchProducts, isMockMode } from "../aliexpress.js";
import { loadPosts, savePosts, pickPost, formatCaption, renderSlide } from "../instagram.js";

const preview = process.argv.includes("--preview");
const date = process.argv.find((a) => /^\d{4}-\d\d-\d\d$/.test(a)) ?? new Date().toISOString().slice(0, 10);
if (isMockMode() && !preview) throw new Error("mock mode: ALI_APP_KEY / ALI_APP_SECRET / ALI_TRACKING_ID missing");

const posts = loadPosts();
if (!preview && posts.at(-1)?.date === date) {
  console.log(`a post for ${date} already exists; nothing to do`);
  process.exit(0);
}
const post = await pickPost({ search: searchProducts, date, posts });
console.log(formatCaption(post));

if (preview) {
  const dir = new URL("../instagram/preview/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const item of post.items) writeFileSync(new URL(`${item.code}.jpg`, dir), await renderSlide(item));
  console.log(`\n🖼️ ${post.items.length} slides in instagram/preview/`);
} else {
  savePosts([...posts, post]);
  console.log(`\n✅ saved codes ${post.items[0].code}–${post.items.at(-1).code}`);
}
