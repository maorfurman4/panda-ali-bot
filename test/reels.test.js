import { test } from "node:test";
import assert from "node:assert/strict";
import { createReelsHandler, POST_TEXT, supabaseApprovals } from "../reels.js";

const OWNER = 42;
function fakeApi() {
  const calls = [];
  let id = 100;
  const api = new Proxy({}, { get: (_t, method) => async (...args) => (calls.push({ method, args }), /^send/.test(method) ? { message_id: ++id } : true) });
  return { api, calls, of: (m) => calls.filter((c) => c.method === m) };
}
const msg = (extra, from = OWNER) => ({ update_id: 1, message: { message_id: 5, from: { id: from }, chat: { id: from, type: "private" }, ...extra } });
const asVideo = (from) => msg({ video: { file_id: "V1", file_size: 9_000_000, mime_type: "video/mp4" } }, from);
const asFile = () => msg({ document: { file_id: "D1", file_size: 12_000_000, mime_type: "video/mp4" } });
// A press carries the preview message itself, so the bot needs no memory between presses (Render may restart it).
const press = (data, preview = { video: { file_id: "V1" } }, from = OWNER) => ({ update_id: 2, callback_query: { id: "q", from: { id: from }, data, message: { message_id: 101, chat: { id: from }, ...preview } } });
const handler = (api, publish = async () => ({ instagram: { ok: true }, facebook: { ok: true } }), download = async (id) => Buffer.from(id)) => createReelsHandler({ api, ownerId: OWNER, publish, download });

test("reels: a video from the owner comes back as a preview with the post text and two buttons", async () => {
  const { api, of } = fakeApi();
  await handler(api)(asVideo());
  const [v] = of("sendVideo");
  assert.equal(String(v.args[0]), String(OWNER));
  assert.equal(v.args[1], "V1");
  assert.ok(v.args[2].caption.includes(POST_TEXT));
  assert.deepEqual(v.args[2].reply_markup.inline_keyboard[0].map((b) => b.callback_data), ["pub", "skip"]);
});

test("reels: a video sent as a FILE keeps its full quality: the preview is the same file and the original is published (owner, 2026-11-14)", async () => {
  const { api, of } = fakeApi();
  const got = [];
  const run = handler(api, async (bytes) => (got.push(bytes.toString()), { instagram: { ok: true }, facebook: { ok: true } }));
  await run(asFile());
  assert.equal(of("sendVideo").length, 0, "not re-sent as a (compressed) video");
  assert.equal(of("sendDocument")[0].args[1], "D1");
  await run(press("pub", { document: { file_id: "D1" } }));
  assert.deepEqual(got, ["D1"]);
});

test("reels: the post text is only the bio line, no link and no hashtags (owner, 2026-11-16)", () => {
  assert.equal(POST_TEXT, "🔗 הקישור לערוץ הדילים בביו 👆");
});

test("reels: 'publish' shows it is working at once, publishes, reports each platform and closes the buttons", async () => {
  const { api, of } = fakeApi();
  const published = [];
  await handler(api, async (bytes, caption, opts) => (published.push({ bytes: bytes.toString(), caption, opts }), { instagram: { ok: true }, facebook: { ok: true } }))(press("pub"));
  assert.deepEqual(published, [{ bytes: "V1", caption: POST_TEXT, opts: { only: null } }]);
  const edits = of("editMessageReplyMarkup").map((c) => c.args[2].reply_markup.inline_keyboard[0][0].text);
  assert.deepEqual(edits, ["⏳ מפרסם...", "✅ פורסם"]);
  assert.match(of("sendMessage").at(-1).args[1], /אינסטגרם: פורסם[\s\S]*פייסבוק: פורסם/);
});

test("reels: a second press while publishing does nothing; a press on a finished one says so", async () => {
  const { api } = fakeApi();
  let release, n = 0;
  const run = handler(api, async () => (n++, await new Promise((r) => (release = r)), { instagram: { ok: true }, facebook: { ok: true } }));
  const first = run(press("pub"));
  await new Promise((r) => setTimeout(r, 5));
  await run(press("pub"));
  release();
  await first;
  await run(press("done"));
  assert.equal(n, 1);
});

test("reels: one platform failing: the other stays published, and 'try again' retries only the failed one", async () => {
  const { api, of } = fakeApi();
  const asks = [];
  const run = handler(api, async (_b, _c, opts) => (asks.push(opts.only), opts.only ? { [opts.only]: { ok: true } } : { instagram: { ok: true }, facebook: { ok: false, error: "(#100) bad id" } }));
  await run(press("pub"));
  assert.match(of("sendMessage").at(-1).args[1], /אינסטגרם: פורסם[\s\S]*פייסבוק: נכשל \(\(#100\) bad id\)/);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data, "pub:facebook");
  await run(press("pub:facebook"));
  assert.deepEqual(asks, [null, "facebook"]);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("reels: 'skip' publishes nothing; a stranger's video and press do nothing; a file over 20 MB gets an explanation", async () => {
  const { api, calls, of } = fakeApi();
  let published = 0;
  const run = handler(api, async () => (published++, {}));
  await run(press("skip"));
  assert.equal(published, 0);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "⏭ דולג");
  const before = calls.length;
  await run(asVideo(7));
  await run(press("pub", undefined, 7));
  assert.equal(calls.length, before);
  assert.equal(published, 0);
  await run(msg({ document: { file_id: "BIG", file_size: 25_000_000, mime_type: "video/mp4" } }));
  assert.match(of("sendMessage").at(-1).args[1], /20MB/);
});

test("reels: each video is published with the text shown in its own preview, so style 2 and 3 get their own post text (owner, 2026-11-14)", async () => {
  const { previewExtra } = await import("../reels.js");
  const { api } = fakeApi();
  const own = "🧅 בצל ושום קצוצים דק תוך שניות.\nכתבו \"פנדה\" בתגובות ואשלח לכם בפרטי 👇";
  const texts = [];
  const run = handler(api, async (_b, caption) => (texts.push(caption), { instagram: { ok: true }, facebook: { ok: true } }));
  await run(press("pub", { document: { file_id: "D1" }, caption: previewExtra(own).caption }));
  await run(press("pub", { video: { file_id: "V1" }, caption: "something else" }));
  assert.deepEqual(texts, [own, POST_TEXT], "an unknown caption falls back to the fixed style-1 text");
});

test("reels: a press tells AURA HQ: approved, uploading, published (1/1); a failed upload is an error and the owner still hears it; a skip says so", async () => {
  const seen = [];
  const report = (...a) => seen.push(a);
  const run = (api, publish, download = async (id) => Buffer.from(id)) => createReelsHandler({ api, ownerId: OWNER, publish, download, report });
  await run(fakeApi().api, async () => ({ instagram: { ok: true }, facebook: { ok: true } }))(press("pub"));
  assert.deepEqual(seen.map((r) => r.slice(0, 2)), [["approve", "done"], ["publish", "working"], ["publish", "done"]]);
  assert.equal(seen[0][2], "אושר לפרסום");
  assert.deepEqual(seen[2][3], { instagram: 1, facebook: 1 });

  seen.length = 0;
  const { api, of } = fakeApi();
  await run(api, async () => ({ instagram: { ok: true }, facebook: { ok: true } }), async () => { throw new Error("download failed"); })(press("pub"));
  assert.deepEqual(seen.at(-1).slice(0, 2), ["publish", "error"]);
  const { where, ...counts } = seen.at(-1)[3];
  assert.deepEqual(counts, { instagram: 0, facebook: 0 });
  assert.equal(where.file, "test/reels.test.js", "the error says where in our own code it was thrown");
  assert.ok(where.line > 0 && where.trace.length >= 1);
  assert.match(of("sendMessage").at(-1).args[1], /נכשל \(download failed\)/, "the failure reaches the owner as before");

  seen.length = 0;
  await run(fakeApi().api, async () => undefined)(press("pub")); // a publisher that answers nothing: the press throws inside
  assert.deepEqual(seen.at(-1).slice(0, 2), ["publish", "error"], "a throw between 'working' and the result never leaves it on working");
  assert.equal(seen.at(-1)[3].where.file, "reels.js", "and it says where in the bot's own file");

  seen.length = 0;
  await run(fakeApi().api, async () => ({ facebook: { ok: true } }))(press("pub:facebook"));
  assert.deepEqual(seen.map((r) => r.slice(0, 2)), [["publish", "working"], ["publish", "done"]]);
  assert.deepEqual(seen[1][3], { facebook: 1 });

  seen.length = 0;
  await run(fakeApi().api, async () => assert.fail("a skip publishes nothing"))(press("skip"));
  assert.deepEqual(seen, [["approve", "done", "דילגת על הרילס"]]);
});

// ---- AURA approvals (aura_approvals in Supabase): the Telegram button and AURA share decide(), so they never disagree ----
// A fake PostgREST for aura_approvals: POST inserts, PATCH ?id=eq.N&status=eq.waiting claims (only a waiting row).
function fakeSupabase({ down = false } = {}) {
  const rows = [];
  const requests = [];
  const fetch = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url, method: init.method, headers: init.headers, body });
    if (down) throw new TypeError("fetch failed");
    const u = new URL(url);
    assert.equal(u.pathname, "/rest/v1/aura_approvals");
    assert.equal(init.headers.Prefer, "return=representation");
    const json = (x) => ({ ok: true, status: 200, json: async () => x });
    if (init.method === "POST") return rows.push({ id: rows.length + 1, status: "waiting", ...body }), json([rows.at(-1)]);
    if (init.method === "PATCH") {
      assert.equal(u.searchParams.get("status"), "eq.waiting");
      const draft = u.searchParams.get("payload->>draft_id"); // a carousel row, by its draft id
      const id = draft ? null : Number(u.searchParams.get("id").replace("eq.", ""));
      const row = rows.find((r) => r.status === "waiting" && (draft ? r.bot === u.searchParams.get("bot").replace("eq.", "") && `eq.${r.payload?.draft_id}` === draft : r.id === id));
      return json(row ? [Object.assign(row, body)] : []);
    }
    if (init.method === "GET") return json(rows.filter((r) => r.id === Number(u.searchParams.get("id").replace("eq.", ""))));
    throw new Error(`unexpected ${init.method}`);
  };
  return { rows, requests, fetch, approvals: supabaseApprovals({ fetch, env: { SUPABASE_URL: "http://sb.test", SUPABASE_SERVICE_KEY: "test-key" } }) };
}
const withApprovals = (api, approvals, publish) => createReelsHandler({ api, ownerId: OWNER, publish, download: async (id) => Buffer.from(id), approvals, report: () => {} });
const counter = () => {
  const done = [];
  return { done, publish: async (bytes, caption, opts) => (done.push({ bytes: bytes.toString(), caption, only: opts.only }), { instagram: { ok: true }, facebook: { ok: true } }) };
};

test("approvals: a preview from the bot is stored as a waiting row and its buttons carry the row id", async () => {
  const { api, of } = fakeApi();
  const sb = fakeSupabase();
  await withApprovals(api, sb.approvals, counter().publish)(asVideo());
  assert.equal(sb.rows.length, 1);
  const [row] = sb.rows;
  assert.deepEqual({ bot: row.bot, kind: row.kind, status: row.status }, { bot: "reels", kind: "publish", status: "waiting" });
  assert.deepEqual(row.payload, { chat_id: String(OWNER), message_id: 101, file_id: "V1", caption: POST_TEXT });
  assert.equal(JSON.stringify(row).includes("test-key"), false, "no secret in the row");
  const edit = of("editMessageReplyMarkup").at(-1);
  assert.equal(edit.args[1], 101);
  assert.deepEqual(edit.args[2].reply_markup.inline_keyboard[0].map((b) => b.callback_data), ["pub#1", "skip#1"]);
});

test("approvals: the insert failing leaves the Telegram flow exactly as today", async () => {
  const { api, of } = fakeApi();
  const sb = fakeSupabase({ down: true });
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await run(asVideo());
  assert.equal(of("editMessageReplyMarkup").length, 0, "the plain pub / skip buttons stay");
  assert.deepEqual(of("sendVideo")[0].args[2].reply_markup.inline_keyboard[0].map((b) => b.callback_data), ["pub", "skip"]);
  await run(press("pub"));
  assert.equal(c.done.length, 1);
});

test("approvals: the Telegram press claims the row, publishes once; AURA approving after it publishes nothing", async () => {
  const { api } = fakeApi();
  const sb = fakeSupabase();
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await run(asVideo());
  await run(press("pub#1"));
  assert.deepEqual(c.done, [{ bytes: "V1", caption: POST_TEXT, only: null }]);
  const patch = sb.requests.find((r) => r.method === "PATCH");
  assert.match(patch.url, /\/rest\/v1\/aura_approvals\?id=eq\.1&status=eq\.waiting$/);
  assert.deepEqual([patch.body.status, patch.body.decided_by], ["approved", "telegram"]);
  assert.ok(!Number.isNaN(Date.parse(patch.body.decided_at)));
  assert.deepEqual(await run.decide({ id: 1 }, "approve", "aura"), { already: true });
  await run(press("pub#1"));
  assert.equal(c.done.length, 1, "published once");
});

test("approvals: AURA approves a waiting row: published once from the row's payload, the preview closes like a press", async () => {
  const { api, of } = fakeApi();
  const sb = fakeSupabase();
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await run(asFile());
  assert.deepEqual(await run.decide({ id: 1 }, "approve", "aura"), { ok: true });
  assert.deepEqual(c.done, [{ bytes: "D1", caption: POST_TEXT, only: null }]);
  assert.deepEqual([sb.rows[0].status, sb.rows[0].decided_by], ["approved", "aura"]);
  const edits = of("editMessageReplyMarkup").slice(1).map((e) => [e.args[1], e.args[2].reply_markup.inline_keyboard[0][0].text]);
  assert.deepEqual(edits, [[101, "⏳ מפרסם..."], [101, "✅ פורסם"]]);
  assert.match(of("sendMessage").at(-1).args[1], /אינסטגרם: פורסם/);
  assert.deepEqual(await run.decide({ id: 1 }, "approve", "aura"), { already: true });
  await run(press("pub#1", { document: { file_id: "D1" } }));
  assert.equal(c.done.length, 1, "a second decide and a late press publish nothing");
});

test("approvals: AURA rejecting skips like the button; a press with no row (old preview) keeps today's behaviour", async () => {
  const { api, of } = fakeApi();
  const sb = fakeSupabase();
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await run(asVideo());
  assert.deepEqual(await run.decide({ id: 1 }, "reject", "aura"), { ok: true });
  assert.equal(sb.rows[0].status, "rejected");
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "⏭ דולג");
  assert.equal(c.done.length, 0);
  const before = sb.requests.length;
  await run(press("pub"));
  assert.equal(c.done.length, 1);
  assert.equal(sb.requests.length, before, "no row, no claim");
});

test("approvals: Supabase down at the press: Maor's button still publishes; AURA's decide fails loudly", async () => {
  const { api } = fakeApi();
  const c = counter();
  const run = withApprovals(api, fakeSupabase({ down: true }).approvals, c.publish);
  await run(press("pub#7"));
  assert.equal(c.done.length, 1);
  await assert.rejects(run.decide({ id: 7 }, "approve", "aura"));
  assert.equal(c.done.length, 1);
});

test("approvals: the button edit failing after the insert closes the row, so AURA can never publish it too", async () => {
  const { api: base, of } = fakeApi();
  let edits = 0; // only the first edit (the row id onto the buttons) fails
  const api = new Proxy(base, { get: (t, m) => (m === "editMessageReplyMarkup" && !edits++ ? async () => { throw new Error("message is not modified"); } : t[m]) });
  const sb = fakeSupabase();
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await run(asVideo());
  assert.deepEqual([sb.rows[0].status, sb.rows[0].decided_by], ["rejected", "none"], "not left waiting");
  assert.deepEqual(await run.decide({ id: 1 }, "approve", "aura"), { already: true });
  assert.equal(c.done.length, 0);
  assert.deepEqual(of("sendVideo")[0].args[2].reply_markup.inline_keyboard[0].map((b) => b.callback_data), ["pub", "skip"]);
  await run(press("pub"));
  assert.equal(c.done.length, 1, "only the plain Telegram button publishes");
});

// ---- The daily carousel (scripts/daily-carousel.js): a text message with cpub#<id> / cskip#<id>, the draft in carousel_drafts ----
const URLS = [1, 2, 3, 4, 5].map((n) => `https://sb.test/storage/v1/object/public/carousels/k/${n}.jpg`);
function fakeDrafts() {
  const rows = { 7: { id: 7, status: "waiting", image_urls: URLS, caption: "כיתוב", alts: ["a1", "a2", "a3", "a4", "a5"] } };
  const calls = [];
  const carousels = {
    claimDraft: async (id, status) => (calls.push(["claim", id, status]), rows[id]?.status === "waiting" ? Object.assign(rows[id], { status }) : null),
    getDraft: async (id) => (calls.push(["get", id]), rows[id] ?? null),
  };
  return { rows, calls, carousels };
}
const cpress = (data) => press(data, { text: "כיתוב" });
const withCarousel = (api, carousels, publishCarousel, extra = {}) => createReelsHandler({ api, ownerId: OWNER, publish: async () => assert.fail("no reel publish"), download: async () => assert.fail("no download"), report: () => {}, carouselReport: () => {}, approvals: { closeCarousel: async () => null }, carousels, publishCarousel, ...extra });
const okBoth = async () => ({ instagram: { ok: true }, facebook: { ok: true } });

test("carousel: cpub#7 claims the draft, publishes its 5 URLs with its caption and alts, and closes to ✅ פורסם", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  const got = [];
  await withCarousel(api, d.carousels, async (urls, caption, alts, opts) => (got.push({ urls, caption, alts, opts }), okBoth()))(cpress("cpub#7"));
  assert.deepEqual(d.calls, [["claim", 7, "published"]]);
  assert.deepEqual(got, [{ urls: URLS, caption: "כיתוב", alts: ["a1", "a2", "a3", "a4", "a5"], opts: { only: null } }]);
  const edits = of("editMessageReplyMarkup").map((c) => [c.args[1], c.args[2].reply_markup.inline_keyboard[0][0].text]);
  assert.deepEqual(edits, [[101, "⏳ מפרסם..."], [101, "✅ פורסם"]]);
  assert.match(of("sendMessage").at(-1).args[1], /אינסטגרם: פורסם[\s\S]*פייסבוק: פורסם/);
});

test("carousel: a second cpub#7 (claim null) publishes nothing and says it was handled; cskip after publish too", async () => {
  const { api, calls } = fakeApi();
  const d = fakeDrafts();
  let n = 0;
  const run = withCarousel(api, d.carousels, async () => (n++, okBoth()));
  await run(cpress("cpub#7"));
  const before = calls.length;
  await run(cpress("cpub#7"));
  await run(cpress("cskip#7"));
  assert.equal(n, 1);
  assert.deepEqual(calls.slice(before).map((c) => [c.method, c.args[1]]), [["answerCallbackQuery", { text: "כבר טופל" }], ["answerCallbackQuery", { text: "כבר טופל" }]]);
});

test("carousel: cskip#7 claims it as skipped, publishes nothing, closes to ⏭ דולג; a later cpub publishes nothing", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  const run = withCarousel(api, d.carousels, async () => assert.fail("a skip publishes nothing"));
  await run(cpress("cskip#7"));
  assert.deepEqual(d.calls, [["claim", 7, "skipped"]]);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "⏭ דולג");
  await run(cpress("cpub#7"));
  assert.equal(d.rows[7].status, "skipped");
});

test("carousel: Instagram fails: ✅/❌ per platform, a cpub#7:instagram retry that reads the draft and publishes only to Instagram", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  const asks = [];
  const run = withCarousel(api, d.carousels, async (_u, _c, _a, opts) => (asks.push(opts.only), opts.only ? { [opts.only]: { ok: true } } : { instagram: { ok: false, error: "(#9004) bad url" }, facebook: { ok: true } }));
  await run(cpress("cpub#7"));
  assert.match(of("sendMessage").at(-1).args[1], /אינסטגרם: נכשל \(\(#9004\) bad url\)[\s\S]*פייסבוק: פורסם/);
  const retry = of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(retry, "cpub#7:instagram");
  await run(cpress(retry)); // round-trip: the button the bot built is the one it parses
  assert.deepEqual(asks, [null, "instagram"]);
  assert.deepEqual(d.calls, [["claim", 7, "published"], ["get", 7]], "the retry reads the draft, it does not claim it again");
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("carousel: the first cpub#7 also posts it to the deals chat once; a retry does not post again", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  const posted = [];
  const run = withCarousel(api, d.carousels, async (_u, _c, _a, opts) => (opts.only ? { [opts.only]: { ok: true } } : { instagram: { ok: false, error: "x" }, facebook: { ok: true } }), { postCarousel: async (draft) => (posted.push(draft.id), true) });
  await run(cpress("cpub#7"));
  await run(cpress("cpub#7:instagram"));
  assert.deepEqual(posted, [7]);
  assert.ok(of("sendMessage").some((c) => /✅ ערוץ הדילים: פורסם/.test(c.args[1])));
});

test("carousel: the deals chat post failing is reported and does not stop the Instagram publish", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  let n = 0;
  await withCarousel(api, d.carousels, async () => (n++, okBoth()), { postCarousel: async () => { throw new Error("chat not found"); } })(cpress("cpub#7"));
  assert.equal(n, 1);
  assert.ok(of("sendMessage").some((c) => /❌ ערוץ הדילים: נכשל \(chat not found\)/.test(c.args[1])));
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("carousel: a failed deals chat post leaves a retry button that posts there only", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  let n = 0, posts = 0;
  const run = withCarousel(api, d.carousels, async () => (n++, okBoth()), { postCarousel: async () => { if (!posts++) throw new Error("chat not found"); return true; } });
  await run(cpress("cpub#7"));
  const retry = of("sendMessage").at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(retry, "cpub#7:deals");
  await run(cpress(retry));
  assert.equal(n, 1, "Instagram and Facebook are not published again");
  assert.equal(posts, 2);
  assert.match(of("sendMessage").at(-1).args[1], /✅ ערוץ הדילים: פורסם/);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("carousel: a draft with nothing to post to the deals chat (postCarousel -> false) sends no deals line", async () => {
  const { api, of } = fakeApi();
  await withCarousel(api, fakeDrafts().carousels, okBoth, { postCarousel: async () => false })(cpress("cpub#7"));
  assert.ok(!of("sendMessage").some((c) => /ערוץ הדילים/.test(c.args[1])));
});

test("carousel: both platforms fail: the retry (cpub#7:all) republishes both without a new claim", async () => {
  const { api, of } = fakeApi();
  const d = fakeDrafts();
  const asks = [];
  let fail = true;
  const run = withCarousel(api, d.carousels, async (_u, _c, _a, opts) => (asks.push(opts.only), fail ? ((fail = false), { instagram: { ok: false, error: "x" }, facebook: { ok: false, error: "y" } }) : okBoth()));
  await run(cpress("cpub#7"));
  const retry = of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(retry, "cpub#7:all");
  await run(cpress(retry));
  assert.deepEqual(asks, [null, null]);
  assert.deepEqual(d.calls, [["claim", 7, "published"], ["get", 7]]);
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("carousel: AURA hears approve/publish under bot 'carousel', and the reel reporter hears nothing", async () => {
  const reel = [], car = [];
  const run = withCarousel(fakeApi().api, fakeDrafts().carousels, okBoth, { report: (...a) => reel.push(a), carouselReport: (...a) => car.push(a) });
  await run(cpress("cpub#7"));
  assert.deepEqual(car.map((r) => r.slice(0, 2)), [["approve", "done"], ["publish", "working"], ["publish", "done"]]);
  assert.deepEqual(reel, []);
  car.length = 0;
  await withCarousel(fakeApi().api, fakeDrafts().carousels, okBoth, { carouselReport: (...a) => car.push(a) })(cpress("cskip#7"));
  assert.deepEqual(car.map((r) => r.slice(0, 2)), [["approve", "done"]]);
});

test("carousel: without the carousel deps a cpub/cskip press answers 'לא זמין' and does nothing", async () => {
  const { api, calls } = fakeApi();
  const run = handler(api, async () => assert.fail("no publish"));
  await run(cpress("cpub#7"));
  await run(cpress("cskip#7"));
  assert.deepEqual(calls.map((c) => [c.method, c.args[1]]), [["answerCallbackQuery", { text: "לא זמין" }], ["answerCallbackQuery", { text: "לא זמין" }]]);
});

test("approvals: AURA's decide refuses a row whose kind is not 'publish' (a carousel row) and changes nothing", async () => {
  const { api, calls } = fakeApi();
  const sb = fakeSupabase();
  const c = counter();
  const run = withApprovals(api, sb.approvals, c.publish);
  await sb.approvals.insert({ bot: "carousel", kind: "carousel", title: "t", payload: { chat_id: "42", message_id: 101, draft_id: 7 } });
  assert.deepEqual(await run.decide({ id: 1 }, "approve", "aura"), { refused: true });
  assert.equal(sb.rows[0].status, "waiting");
  assert.equal(sb.requests.some((r) => r.method === "PATCH"), false);
  assert.equal(c.done.length, 0);
  assert.equal(calls.length, 0);
});

test("reels and carousels: the '⏳ מפרסם...' edit failing does not stop the publish", async () => {
  const { api, calls } = fakeApi();
  let first = true;
  const flaky = new Proxy(api, { get: (t, m) => (m === "editMessageReplyMarkup" ? async (...a) => { if (first) { first = false; throw new Error("message is not modified"); } return t[m](...a); } : t[m]) });
  const c = counter();
  await handler(flaky, c.publish)(press("pub"));
  assert.equal(c.done.length, 1);
  assert.match(calls.filter((x) => x.method === "sendMessage").at(-1).args[1], /אינסטגרם: פורסם/);
  first = true;
  let n = 0;
  await withCarousel(flaky, fakeDrafts().carousels, async () => (n++, okBoth()))(cpress("cpub#7"));
  assert.equal(n, 1);
});

test("carousel: a publish or skip closes its AURA row (by draft id, telegram); a failing close only logs", async () => {
  for (const [data, status] of [["cpub#7", "approved"], ["cskip#7", "rejected"]]) {
    const sb = fakeSupabase();
    await sb.approvals.insert({ bot: "carousel", kind: "carousel", title: "t", payload: { chat_id: "42", message_id: 101, draft_id: 7 } });
    let n = 0;
    await withCarousel(fakeApi().api, fakeDrafts().carousels, async () => (n++, okBoth()), { approvals: sb.approvals })(cpress(data));
    const patch = sb.requests.find((r) => r.method === "PATCH");
    assert.equal(new URL(patch.url).search, "?bot=eq.carousel&payload-%3E%3Edraft_id=eq.7&status=eq.waiting");
    assert.equal(patch.body.decided_by, "telegram");
    assert.ok(patch.body.decided_at);
    assert.equal(sb.rows[0].status, status);
    assert.equal(n, data === "cpub#7" ? 1 : 0);
  }
  const { api, of } = fakeApi();
  let n = 0;
  await withCarousel(api, fakeDrafts().carousels, async () => (n++, okBoth()), { approvals: fakeSupabase({ down: true }).approvals })(cpress("cpub#7"));
  assert.equal(n, 1, "Supabase down for AURA never blocks the publish");
  assert.equal(of("editMessageReplyMarkup").at(-1).args[2].reply_markup.inline_keyboard[0][0].text, "✅ פורסם");
});

test("carousel: the draft store down at the press: 'שגיאה, נסו שוב', nothing published or edited", async () => {
  for (const data of ["cpub#7", "cskip#7", "cpub#7:instagram"]) {
    const { api, calls } = fakeApi();
    const down = async () => { throw new TypeError("fetch failed"); };
    let closes = 0;
    await withCarousel(api, { claimDraft: down, getDraft: down }, async () => assert.fail("no publish"), { approvals: { closeCarousel: async () => closes++ } })(cpress(data));
    assert.deepEqual(calls.map((c) => [c.method, c.args[1]]), [["answerCallbackQuery", { text: "שגיאה, נסו שוב" }]]);
    assert.equal(closes, 0);
  }
});
