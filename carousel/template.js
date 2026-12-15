import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");
const url = (p) => pathToFileURL(p).href;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Heebo: system-installed first (CI), then the local user font, so the system font wins.
const CSS = `
@font-face{font-family:HeeboFile;src:url('${url(path.join(os.homedir(), "Library/Fonts/Heebo-VariableFont_wght.ttf"))}');font-weight:100 900}
*{margin:0;box-sizing:border-box}
html,body{width:1080px;height:1350px;overflow:hidden}
body{background:#FFF6E6;font-family:Heebo,HeeboFile,sans-serif;color:#141414;direction:rtl;position:relative;padding:64px 72px}
.top{display:flex;justify-content:space-between;align-items:center;font-size:34px;font-weight:800}
h1{text-wrap:balance;font-size:84px;font-weight:900;line-height:1.08;margin-top:26px;letter-spacing:-1px}
h1 mark{background:linear-gradient(transparent 55%,#FFD23F 55%);color:inherit;padding:0 6px}
p{font-size:40px;font-weight:500;line-height:1.35;margin-top:22px;color:#333}
.card{position:absolute;background:#fff;border:6px solid #141414;border-radius:36px;box-shadow:16px 16px 0 #141414;overflow:hidden}
.card img{display:block;width:100%;height:100%;object-fit:cover}
.pd{position:absolute;border-radius:50%;border:6px solid #141414;box-shadow:10px 10px 0 #141414;overflow:hidden}.pd img{width:100%;height:100%;display:block}
.tip{margin-top:26px;background:#fff;border:5px solid #141414;border-radius:28px;padding:22px 28px;font-size:36px;font-weight:600;line-height:1.35;box-shadow:8px 8px 0 #FFD23F}
.trust{display:inline-block;margin-top:24px;background:#141414;color:#FFF6E6;border-radius:30px;padding:10px 24px;font-size:32px;font-weight:700}
.sizes{position:absolute;left:110px;right:110px;bottom:160px;display:flex;align-items:flex-end;justify-content:space-between;direction:ltr}
.sizes div{text-align:center;font-size:28px;font-weight:800}
.sizes i{display:block;margin:0 auto 10px;border:5px solid #141414;border-radius:50%;background:#FFD23F55}
/* cover: height = 1350 - top padding 64 - top bar 52 - 170 kept for the teaser button */
.cover{display:flex;flex-direction:column;height:1064px}
.shot{position:relative;flex:1;min-height:200px;max-height:600px;margin-top:74px}
.next{position:absolute;bottom:50px;right:72px;background:#FFD23F;border:5px solid #141414;border-radius:40px;padding:12px 30px;font-size:36px;font-weight:800;box-shadow:6px 6px 0 #141414}
`;

const card = (img, x, y, w, h, rot = -2) =>
  `<div class=card style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:rotate(${rot}deg)"><img src="${url(img)}"></div>`;

function page(body, { teaser, peek } = {}) {
  const pk = peek ? card(peek, 990, 560, 520, 560, 4) : ""; // next slide's photo peeks in at the edge
  return `<!doctype html><html lang=he dir=rtl><head><meta charset=utf-8><style>${CSS}</style></head><body>
<div class=top><span style="display:flex;align-items:center;gap:12px"><img src="${url(path.join(ASSETS, "panda-thumb.png"))}" style="width:52px;height:52px;border-radius:50%;border:3px solid #141414">פנדה דילים</span></div>${body}${pk}
${teaser ? `<div class=next>${esc(teaser)} →</div>` : ""}</body></html>`;
}

// Highlight the last two words of the cover question.
function highlight(q) {
  const w = String(q).trim().split(/\s+/);
  const k = Math.max(0, w.length - 2);
  const head = w.slice(0, k).map(esc).join(" ");
  return `${head}${head ? "<br>" : ""}<mark>${w.slice(k).map(esc).join(" ")}</mark>`;
}

export function slidesHtml({ texts, teasers, trust, images, sizes }) {
  const { cover, uses, close } = texts;
  if (!Array.isArray(uses) || uses.length < 3) throw new Error("carousel needs at least 3 use slides");
  const peek = (i) => images.uses[i - 1];
  const slides = [
    // Text in flow, then the photo block takes the rest: the badge and the peek hang off the photo block, so a long
    // question pushes them down and can never cover the name or the trust pill.
    page(`<div class=cover><h1 style="margin-top:50px;font-size:92px">${highlight(cover.question)}</h1><p style="font-size:46px;font-weight:700;color:#141414">הכירו את ${esc(cover.name)}.</p><div><span class=trust>${esc(trust.sold)} כבר קנו · ${esc(trust.rating)}% מרוצים</span></div>`
      + `<div class=shot><div class=card style="left:28px;top:0;width:600px;height:100%;transform:rotate(-2deg)"><img src="${url(images.cover)}"></div>`
      + `<div class=pd style="width:200px;height:200px;left:528px;top:-50px;transform:rotate(6deg)"><img src="${url(path.join(ASSETS, "panda-thumb.png"))}"></div>`
      + (peek(1) ? `<div class=card style="left:918px;top:0;width:520px;height:100%;transform:rotate(4deg)"><img src="${url(peek(1))}"></div>` : "") + `</div></div>`,
      { teaser: teasers[0] }),
  ];
  uses.slice(0, 3).forEach((u, k) => {
    const i = k + 2;
    const circles = i === 4 && sizes?.length;
    const body = `<h1 style="margin-top:30px">${esc(u.title)}</h1><div class=tip>${esc(u.tip)}</div>`
      + (circles
        ? `<div class=sizes>${sizes.map((s) => `<div><i style="width:${s.px}px;height:${s.px}px"></i>${esc(s.cm)} ס״מ</div>`).join("")}</div>` + card(images.uses[k], 330, 640, 400, 340, 3)
        : card(images.uses[k], 170, 640, 560, 540));
    slides.push(page(body, { teaser: teasers[i - 1], peek: i < 5 ? peek(i) : undefined }));
  });
  slides.push(page(`<h1 style="margin-top:90px;font-size:88px">${highlight(close.send)}</h1><p style="font-size:42px;margin-top:30px">ושמרו גם לעצמכם, לפעם הבאה.</p><div style="margin-top:50px;background:#141414;color:#FFF6E6;border-radius:36px;padding:40px 46px;font-size:46px;font-weight:800;line-height:1.3;width:620px">הקישור לערוץ הדילים נמצא בביו</div>`
    + `<div class=pd style="width:280px;height:280px;left:80px;bottom:150px;transform:rotate(-6deg)"><img src="${url(path.join(ASSETS, "panda-bags.png"))}"></div>`));
  return slides;
}
