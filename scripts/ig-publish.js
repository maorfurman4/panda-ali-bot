// Publishes the latest post in instagram/posts.json as an Instagram carousel. The slides are served by the bot's
// server (/ig/<code>.jpg), so this waits until the deploy that contains the post is live.
// Env: IG_ACCESS_TOKEN (long-lived Instagram User token), SERVER_URL (e.g. https://panda-ali-bot.onrender.com)
import { loadPosts, formatCaption, graph, publishCarousel } from "../instagram.js";

const DEPLOY_WAIT_MS = 15 * 60_000;
const token = process.env.IG_ACCESS_TOKEN;
const server = process.env.SERVER_URL?.replace(/\/+$/, "");
if (!token || !server) throw new Error("IG_ACCESS_TOKEN and SERVER_URL are required");

const post = loadPosts().at(-1);
if (!post) throw new Error("instagram/posts.json has no post");

// A refresh moves the 60-day expiry forward on every run.
// shortcut: assumes the refreshed token string stays usable as the stored secret; if Meta starts returning a
// different string, store it with a GitHub token that can update secrets.
const fresh = await graph("/refresh_access_token", { token, params: { grant_type: "ig_refresh_token" } });
if (fresh.access_token !== token) console.warn("⚠️ the refreshed token differs from IG_ACCESS_TOKEN; update the secret");
console.log(`🔑 token valid for ${Math.round(fresh.expires_in / 86_400)} days`);

const me = await graph("/me", { token, params: { fields: "user_id,username" } });
const last = (await graph(`/${me.user_id}/media`, { token, params: { fields: "timestamp", limit: "1" } })).data?.[0];
if (last?.timestamp?.slice(0, 10) === post.date) {
  console.log(`@${me.username} already posted on ${post.date}; nothing to do`);
  process.exit(0);
}

const imageUrls = post.items.map((i) => `${server}/ig/${i.code}.jpg`);
const until = Date.now() + DEPLOY_WAIT_MS;
for (;;) {
  const res = await fetch(imageUrls.at(-1), { signal: AbortSignal.timeout(60_000) }).catch(() => null); // the free server may be waking up
  if (res?.ok && res.headers.get("content-type")?.startsWith("image/jpeg")) break;
  if (Date.now() > until) throw new Error(`${imageUrls.at(-1)} not served after ${DEPLOY_WAIT_MS / 60_000} min (deploy failed?)`);
  await new Promise((r) => setTimeout(r, 15_000));
}

const id = await publishCarousel({ token, userId: me.user_id, imageUrls, caption: formatCaption(post) });
console.log(`✅ published to @${me.username}: media ${id}, codes ${post.items[0].code}–${post.items.at(-1).code}`);
