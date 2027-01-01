// Publishes a finished Reel (mp4 bytes) to Instagram @panda_dilim and the Facebook Page "פנדה דילים" through Meta's Graph
// API, uploading the file itself (resumable upload: no public URL needed). Steps as in Meta's docs, read 2026-11-14:
//   Instagram: developers.facebook.com/docs/instagram-platform/content-publishing/resumable-uploads
//   Facebook:  developers.facebook.com/docs/video-api/guides/reels-publishing (3-90 s, 9:16, AAC 48 kHz, 30 a day)
// One platform failing never stops the other. Errors carry Meta's message, never the token.
const GRAPH = "https://graph.facebook.com/v27.0";
const RUPLOAD = "https://rupload.facebook.com";
const IG_WAIT_MS = 10_000; // Instagram processes the video before it can be published
const IG_WAIT_TRIES = 30; // up to 5 minutes

async function call(fetch, url, { token, json, headers = {}, body, method = json || body ? "POST" : "GET" } = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: token.startsWith("OAuth ") ? token : `Bearer ${token}`, ...(json ? { "content-type": "application/json" } : {}), ...headers },
    ...(json ? { body: JSON.stringify(json) } : body ? { body } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw Object.assign(new Error(data.error?.message ?? `HTTP ${res.status}`), { code: data.error?.code });
  return data;
}

const upload = (fetch, url, token, bytes) =>
  call(fetch, url, { token: `OAuth ${token}`, body: bytes, headers: { offset: "0", file_size: String(bytes.length), "content-type": "application/octet-stream" } });

// Publishes a container once Instagram has processed it. Code 9007 ("Media ID is not available") means not ready yet, and
// comes even after status FINISHED (2026-12-24), so it waits like a container in progress.
async function publishWhenReady(id, { fetch, token, igId, sleep }) {
  let notReady = null;
  for (let i = 0; i < IG_WAIT_TRIES; i++) {
    const { status_code: s } = await call(fetch, `${GRAPH}/${id}?fields=status_code`, { token });
    if (s === "PUBLISHED") return { id }; // an earlier try went through although it answered 9007
    if (s === "ERROR" || s === "EXPIRED") throw new Error(`Instagram processing ${s}`);
    if (s === "FINISHED") {
      try {
        return { id: (await call(fetch, `${GRAPH}/${igId}/media_publish`, { token, json: { creation_id: id } })).id };
      } catch (e) {
        if (e.code !== 9007) throw e;
        notReady = e;
      }
    }
    await sleep(IG_WAIT_MS);
  }
  throw notReady ?? new Error("Instagram still processing after 5 minutes");
}

async function instagram(bytes, caption, { fetch, token, igId, sleep }) {
  const container = await call(fetch, `${GRAPH}/${igId}/media`, { token, json: { media_type: "REELS", upload_type: "resumable", caption } });
  await upload(fetch, container.uri ?? `${RUPLOAD}/ig-api-upload/v27.0/${container.id}`, token, bytes);
  return publishWhenReady(container.id, { fetch, token, igId, sleep });
}

async function facebook(bytes, caption, { fetch, token, pageId }) {
  const start = await call(fetch, `${GRAPH}/${pageId}/video_reels`, { token, json: { upload_phase: "start", access_token: token } });
  await upload(fetch, start.upload_url ?? `${RUPLOAD}/video-upload/v27.0/${start.video_id}`, token, bytes);
  await call(fetch, `${GRAPH}/${pageId}/video_reels`, { token, json: { upload_phase: "finish", video_id: start.video_id, video_state: "PUBLISHED", description: caption, access_token: token } });
  return { id: start.video_id };
}

// Runs each platform's job, never throws: {platform: {ok, id|error}} with the token scrubbed from errors.
async function settle(jobs, only, token) {
  const missing = !token ? "META_PAGE_TOKEN" : null;
  const names = Object.keys(jobs).filter((p) => !only || p === only);
  const settled = await Promise.allSettled(names.map((p) => (missing ? Promise.reject(new Error(`${missing} is missing`)) : jobs[p]())));
  const clean = (m) => (token ? String(m).split(token).join("***") : String(m));
  return Object.fromEntries(names.map((p, i) => [p, settled[i].status === "fulfilled" ? { ok: true, id: settled[i].value.id } : { ok: false, error: clean(settled[i].reason?.message ?? "error") }]));
}

// only: "facebook" on a retry, so a platform already published isn't posted twice.
export async function publishReel(bytes, caption, { fetch = globalThis.fetch, token, igId, pageId, only = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  return settle({ instagram: () => (igId ? instagram(bytes, caption, { fetch, token, igId, sleep }) : Promise.reject(new Error("META_IG_ID is missing"))), facebook: () => (pageId ? facebook(bytes, caption, { fetch, token, pageId }) : Promise.reject(new Error("META_PAGE_ID is missing"))) }, only, token);
}

async function instagramCarousel(urls, caption, alts, { fetch, token, igId, sleep }) {
  const children = (withAlt) => Promise.all(urls.map((image_url, i) => call(fetch, `${GRAPH}/${igId}/media`, { token, json: { image_url, is_carousel_item: true, ...(withAlt ? { alt_text: alts[i] } : {}) } })));
  // Meta may reject alt_text, and not always by name ("Invalid parameter"): on any child failure redo every child once without it.
  const kids = await children(true).catch(() => children(false));
  const parent = await call(fetch, `${GRAPH}/${igId}/media`, { token, json: { media_type: "CAROUSEL", children: kids.map((k) => k.id).join(","), caption } });
  return publishWhenReady(parent.id, { fetch, token, igId, sleep });
}

async function facebookCarousel(urls, caption, { fetch, token, pageId }) {
  const photos = await Promise.all(urls.map((url) => call(fetch, `${GRAPH}/${pageId}/photos`, { token, json: { url, published: false } })));
  return call(fetch, `${GRAPH}/${pageId}/feed`, { token, json: { message: caption, attached_media: photos.map((p) => ({ media_fbid: p.id })) } });
}

// Same result shape as publishReel. urls: 5 public JPEG URLs; alts: matching alt texts.
export async function publishCarousel(urls, caption, alts, { fetch = globalThis.fetch, token, igId, pageId, only = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  return settle({ instagram: () => (igId ? instagramCarousel(urls, caption, alts, { fetch, token, igId, sleep }) : Promise.reject(new Error("META_IG_ID is missing"))), facebook: () => (pageId ? facebookCarousel(urls, caption, { fetch, token, pageId }) : Promise.reject(new Error("META_PAGE_ID is missing"))) }, only, token);
}
