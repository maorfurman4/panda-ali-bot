import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { slidesHtml } from "./template.js";

const run = promisify(execFile);

export async function renderSlides(spec, outDir, { chrome = process.env.CHROME } = {}) {
  if (!chrome) throw new Error("CHROME path not set");
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const [i, html] of slidesHtml(spec).entries()) {
    const base = path.join(outDir, `slide${i + 1}`);
    fs.writeFileSync(`${base}.html`, html);
    await run(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox", "--force-device-scale-factor=1",
      "--window-size=1080,1350", `--screenshot=${base}.png`, pathToFileURL(`${base}.html`).href], { timeout: 60000 });
    await sharp(`${base}.png`).jpeg({ quality: 85 }).toFile(`${base}.jpg`);
    fs.rmSync(`${base}.html`); fs.rmSync(`${base}.png`);
    files.push(`${base}.jpg`);
  }
  return files;
}
