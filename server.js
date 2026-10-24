// HTTP server: /health always; /webhook only in webhook mode, verified via the X-Telegram-Bot-Api-Secret-Token header;
// /ig/<code>.jpg serves the Instagram slides (Meta fetches them when the daily post is published).
import express from "express";
import { webhookCallback } from "grammy";
import { isMockMode } from "./aliexpress.js";
import { loadPosts, findItem, renderSlide } from "./instagram.js";

const SLIDE_CACHE_MAX = 50;

export function createApp({ bot, mode, webhookSecret, posts = loadPosts(), render = renderSlide }) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/health", (_req, res) => res.json({ ok: true, mode, mock: isMockMode() }));
  if (webhookSecret) {
    // onTimeout "return": answer Telegram fast and keep working, so a slow search isn't redelivered and answered twice.
    app.post("/webhook", express.json(), webhookCallback(bot, "express", { secretToken: webhookSecret, onTimeout: "return" }));
  }
  const slides = new Map();
  app.get("/ig/:file", async (req, res) => {
    const item = findItem(posts, req.params.file.match(/^(\d+)\.jpg$/)?.[1]);
    if (!item) return res.sendStatus(404);
    try {
      if (!slides.has(item.code)) {
        if (slides.size >= SLIDE_CACHE_MAX) slides.clear();
        slides.set(item.code, await render(item));
      }
      res.type("image/jpeg").send(slides.get(item.code));
    } catch (e) {
      console.error(`slide ${item.code} failed: ${e.message}`);
      res.sendStatus(502);
    }
  });
  return app;
}
