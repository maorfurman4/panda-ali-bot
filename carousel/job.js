// Small pure helpers for scripts/daily-carousel.js.
import { notAgain } from "../reel-style3.js";

// The product's photos: main first, https only, no repeats, at most `max`.
export function photoUrls(p, max = 8) {
  const all = [p.product_main_image_url, ...(p.product_small_image_urls?.string ?? [])];
  return [...new Set(all.filter((u) => typeof u === "string" && u.startsWith("https://")))].slice(0, max);
}

// Storage folder of one draft: <Israel date>-<product id>-<run>.
export const draftKey = (id, run, now = Date.now()) =>
  `${new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" })}-${id}-${run}`;

// Never the carousel's own used/skipped products, nor any the reels already showed.
export const skipList = (carouselState, reelsState) => [...new Set([...notAgain(carouselState), ...notAgain(reelsState)].map(String))];

// The cover's trust pill: "4,285" sold, rating without the "%".
export const trustOf = (p) => ({ sold: Number(p.lastest_volume).toLocaleString("en-US"), rating: parseFloat(p.evaluate_rate) });

// The run's time budget: past it no new product attempt or Gemini call starts (Gemini once took 12 minutes to fail).
export const BUDGET_MS = 20 * 60e3;
export const overBudget = (start, now = Date.now(), ms = BUDGET_MS) => now - start > ms;

// Why a step threw: "slow" (budget out), "gemini" (the Gemini call itself failed), or null (a bug or anything else).
export const failureKind = (e) => (e?.slow ? "slow" : e?.gemini ? "gemini" : null);
