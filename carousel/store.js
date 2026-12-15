import { readFile } from "node:fs/promises";

// Carousel drafts (table carousel_drafts) and slide images (public bucket "carousels") in the AURA Supabase.
// Same env and headers as supabaseApprovals in reels.js. Errors carry the table/status only, never the key or the URL.
export function carouselStore({ fetch = globalThis.fetch, env = process.env } = {}) {
  const url = (env.AURA_SUPABASE_URL || env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.AURA_SUPABASE_KEY || env.SUPABASE_SERVICE_KEY;
  const need = () => { if (!url || !key) throw new Error("Supabase is not set"); };
  const auth = { apikey: key, Authorization: `Bearer ${key}` };
  const publicBase = `${url}/storage/v1/object/public/carousels/`;

  const rest = async (query, method, body) => {
    need();
    const r = await fetch(`${url}/rest/v1/carousel_drafts${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000), headers: { ...auth, "Content-Type": "application/json", Prefer: "return=representation" } });
    if (!r.ok) throw new Error(`carousel_drafts: HTTP ${r.status}`);
    return r.json();
  };
  const storage = async (path, method, body, headers) => {
    need();
    const r = await fetch(`${url}/storage/v1/object/carousels${path}`, { method, body, signal: AbortSignal.timeout(30000), headers: { ...auth, ...headers } });
    if (!r.ok) throw new Error(`carousels storage: HTTP ${r.status}`);
  };

  return {
    // paths: the 5 JPEGs in slide order; n = 1..5
    uploadImages: async (draftKey, paths) => {
      need();
      const urls = [];
      for (const [i, p] of paths.entries()) {
        const name = `${draftKey}/${i + 1}.jpg`;
        await storage(`/${name}`, "POST", await readFile(p), { "Content-Type": "image/jpeg", "x-upsert": "true" });
        urls.push(publicBase + name);
      }
      return urls;
    },
    saveDraft: async (row) => ({ id: (await rest("", "POST", row))[0].id }),
    getDraft: async (id) => (await rest(`?id=eq.${Number(id)}&select=*`, "GET"))[0] ?? null,
    // Takes the row only while it is waiting: a double press or a press after skip gets null.
    claimDraft: async (id, status) => (await rest(`?id=eq.${Number(id)}&status=eq.waiting`, "PATCH", { status }))[0] ?? null,
    setPreview: async (id, messageId) => { await rest(`?id=eq.${Number(id)}`, "PATCH", { preview_message_id: messageId }); },
    // Old decided drafts lose their images but keep the row; image_urls=[] makes a rerun a no-op.
    purgeOld: async (days = 7) => {
      const before = new Date(Date.now() - days * 864e5).toISOString();
      const rows = (await rest(`?status=neq.waiting&created_at=lt.${encodeURIComponent(before)}&select=id,image_urls`, "GET")).filter((r) => r.image_urls?.length);
      for (const r of rows) {
        const prefixes = r.image_urls.map((u) => u.slice(publicBase.length));
        await storage("", "DELETE", JSON.stringify({ prefixes }), { "Content-Type": "application/json" });
        await rest(`?id=eq.${Number(r.id)}`, "PATCH", { image_urls: [] });
      }
      return rows.length;
    },
  };
}
