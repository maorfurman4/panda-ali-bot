# Daily List Carousel ("N דברים שאתם חייבים ל...") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once a day, build a 7-10 slide Hebrew list carousel ("7 דברים שאתם חייבים לאוטו שלכם"): one product per slide, picked from a fixed theme. Send it to the owner for approval. On his press, publish it to Instagram and Facebook and post the products' affiliate links to the Telegram group `@panda_deals_il`.

**Architecture:** This replaces the single-product "uses" carousel and keeps its infrastructure:
- the job skeleton in `scripts/daily-carousel.js`: time budget, `geminiStop`, dry and auto modes, AURA stations;
- `carousel/store.js`, `carousel/render.js`, `meta.js` `publishCarousel`;
- the `cpub`/`cskip` buttons in `reels.js`, and `daily-carousel.yml`.

The job does the following:
1. Picks a theme from `carousel/themes.json`.
2. Searches one product per product type.
3. Makes one Gemini vision call that picks a photo and a crop box for every candidate.
4. Makes one write call and one checker call.
5. Renders the slides in the approved look.
6. Saves a draft that also holds the products and their short affiliate links.

The server's publish press now covers three places: Instagram, Facebook and the Telegram group. The group post is sent with the deals bot.

**Tech Stack:** Node 24 ESM, `node:test`, grammy `Api`, Gemini REST (`geminiAny`/`SCRIPT_MODELS` in `reel-style3.js`, free tier), sharp, headless Chrome, Supabase REST + Storage, Meta Graph v27.0.

**Spec:** `docs/superpowers/specs/2026-12-15-list-carousel-design.md` (binding, owner-approved). Approved look: `docs/list-carousel-example/slide1-9.jpg`. The HTML that produced it is `mk.py` (owner's example script); its CSS values are copied into Task 5 below. The old spec `docs/superpowers/specs/2026-12-15-carousel-design.md` and its plan `docs/superpowers/plans/2026-12-15-carousel.md` are superseded except where this plan says "unchanged".

**Prerequisites (controller, before Task 7's live run):**
- PR #31 (`fix/gemini-long-wait`) is merged into this branch's base. With it, `gemini()` throws at once when Google asks to wait over 120 s. The budget logic here assumes that.
- `supabase/carousel-list.sql` (Task 6) is applied to production.
- `DEALS_BOT_TOKEN` is set on Render. The deals bot is already admin in `@panda_deals_il`.

## Global Constraints
- Slides: 1080×1350 JPG, quality 85 (unchanged `render.js`). Slide count = 2 + number of products. The number of products is 5 to 8, so 7 to 10 slides. Telegram albums hold at most 10.
- Cover: black `#141414` background, giant yellow `#FFD23F` number, then the white title `<theme.title>`. The full title reads `N דברים שאתם חייבים ל<...> שלכם`. Below it the theme emoji and `החליקו →`. No subtitle. **No product from the list on the cover.**
- Product slide: a big photo card (black 7px frame, hard shadow, tilt alternating -1.2°/+1.2°), a number circle, the name, one line. The background alternates: cream `#FFF6E6` on odd slides, yellow `#FFD23F` on even ones.
- Close slide: `כל הקישורים למוצרים` + highlighted `נמצאים בביו`, then `שמרו את הפוסט 🔖`, then the theme's `ושלחו למי ש...` line, then `panda-bags.png` in a circle.
- `פנדה דילים` with the panda thumb appears on every slide.
- Never on slides: price, "כבר קנו"/sold counts, tags, dots, slide counters.
- Product gate (unchanged `carouselWeakness`):
  - `lastest_volume >= 1000` and `evaluate_rate >= 95`, not a look-alike brand;
  - one product per type, the most sold first;
  - not shown in a carousel in the last **60** days.
- A theme is not repeated within **30** days. Fewer than **5** good products moves on to the next theme. At most **8** products.
- Hebrew: plural address. No `BANNED` phrase (`carousel/rules.js`). No price, no emoji, no digits in names or lines.
  - Name: at most **5** words.
  - Line: at most **12** words, and it describes what the chosen photo shows.
- Instagram caption: one opening line, then `הקישורים לכל המוצרים בערוץ, הקישור בביו`, then at most 5 hashtags.
- Group post: the full title, then `1. <name> – <affiliate link>` lines in slide order.
- Gemini free tier only (`SCRIPT_MODELS`), no OpenAI. About 3-5 calls a run, at most 6: vision at most 2, write and check at most 4.
- Nothing publishes without the owner's press. Secrets never go into logs or messages.

## Review Focus
1. **Two of the three places fail** (e.g. Instagram and the Telegram group): the retry button must redo only those two. A redo of "all" would post Facebook twice. Test in Task 6.
2. **One AliExpress product matches two types** (the same gel for "vent gel" and "cleaning gel"): it must appear once, under the first type. Test in Task 2.
3. **Link shortening fails silently.** `shortenLinks` keeps the ~1 KB original links, which breaks the owner message (4096 chars) and the group post. The run must stop with a note. Test in Task 7 (`allShort`).
4. **A theme whose photos fail the vision step every day:** it must rest 30 days instead of costing a Gemini call every morning forever. Test in Task 2 (`themeOrder` skips recently skipped themes); Task 7 marks it.
5. **The state file still holds the old single-product carousel entries** (`used: [{id, at, auto}]` without `products`): no crash, `sentToday` still counts them, and they are not treated as products of the last 60 days. Test in Task 2.

---

### Task 1: List text rules

**Files:**
- Modify: `carousel/rules.js`. Add the new exports. Keep the old ones (`FORMATS`, `formatFor`, `textProblems`, `teasers`, `MAX_COVER_WORDS`) until Task 7 removes them.
- Test: `test/carousel-rules.test.js`. Add new tests; the old tests stay until Task 7.

**Interfaces:**
- Consumes: the existing `BANNED`, `BANNED_RE`, `plainProblems(label, s)`, `carouselWeakness(p)` in `carousel/rules.js`.
- Produces:
  - `MAX_NAME_WORDS = 5`, `MAX_LINE_WORDS = 12`.
  - `listProblems(o: {items: [{name, line}], line, tags}, n: number) -> string[]`. Each problem is a short English label such as `item3.name: at most 5 words, has 6`. It reports:
    - `items.length !== n`;
    - an empty name or line;
    - name words > 5, or line words > 12 (split on whitespace);
    - in a name or line: a banned phrase, `₪`/`שקל`, an emoji, any digit `\d`, a `#`, or `/כבר קנו|נמכר/`;
    - the caption `line` empty or failing `plainProblems`;
    - tags not 1..5, a tag with whitespace, or a tag failing `plainProblems`.
  - `caption({line, tags}) -> string`: `[line, "הקישורים לכל המוצרים בערוץ, הקישור בביו", "#t1 #t2 ..."]` joined by `"\n\n"`. Throws on more than 5 tags. This replaces the old `caption`; the old middle line goes away.
  - `alts(title: string, items: [{name, line}]) -> string[]`: `[title, ...items.map((t, i) => `${i + 1}. ${t.name}: ${t.line}`), "כל הקישורים למוצרים נמצאים בביו"]`.

- [ ] **Step 1: Write the failing tests** in `test/carousel-rules.test.js`:
  - `listProblems` on the approved example returns `[]`. The example is the 7 `{name, line}` pairs below, with `line: "7 מוצרים קטנים שעושים את הנסיעה נוחה יותר."` and `tags: ["עליאקספרס","אביזרילרכב","דילים","פנדהדילים"]`. A digit in the caption line is fine: only names and lines refuse digits.
    - `מסך מהירות לדשבורד` / `המהירות והשעה מולכם, בלי להוריד את העיניים מהכביש.`
    - `משאבת אוויר אלחוטית לצמיגים` / `מנפחים צמיג בעצמכם, בלי לחפש תחנת דלק.`
    - `מחזיק מגנטי שגם מטעין` / `מצמידים את הטלפון והוא נטען, בלי כבל.`
    - `ג'ל לניקוי פתחי המיזוג` / `נכנס לחריצים ושולף את האבק שמטלית לא מגיעה אליו.`
    - `מטריית שמש לשמשה` / `נפתחת כמו מטרייה, והאוטו לא הופך לתנור בצהריים.`
    - `ממלא לרווח שליד המושב` / `הטלפון והמפתחות לא נופלים יותר לחור שליד המושב.`
    - `פס תאורה לדשבורד` / `נכנס לחריץ בלי דבק, ומאיר בצבע שבוחרים.`
  - Each of these gives a problem matching its label:
    - a 6-word name → `/item1.name: at most 5/`;
    - a 13-word line;
    - `"רק 30 ₪"`;
    - `"גלו את המחזיק"` (banned);
    - `"4,000 כבר קנו"`;
    - a name with `🚗`;
    - `n = 8` for 7 items → `/items: needs exactly 8/`;
    - 6 tags.
  - `caption({line: "שורה", tags: ["א", "#ב"]}) === "שורה\n\nהקישורים לכל המוצרים בערוץ, הקישור בביו\n\n#א #ב"`. 6 tags throw.
  - `alts("7 דברים", [{name: "א", line: "ב"}])` deep-equals `["7 דברים", "1. א: ב", "כל הקישורים למוצרים נמצאים בביו"]`.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-rules.test.js`. Expected: FAIL (`listProblems` is not exported).
- [ ] **Step 3: Implement** `listProblems`, `alts`, the new `caption` and the two constants in `carousel/rules.js`. Reuse `BANNED_RE`, `emojis` and `plainProblems`.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS. The old carousel tests that assert the old caption middle line are updated to the new line in this step.
- [ ] **Step 5: Commit.** `git add carousel/rules.js test/carousel-rules.test.js && git commit -m "feat(carousel): list text rules, caption and alt texts"`

---

### Task 2: Themes and the list picker

**Files:**
- Create: `carousel/themes.json`, `carousel/list.js`
- Test: `test/carousel-list.test.js`

**Interfaces:**
- Consumes: `carouselWeakness(p)` (`carousel/rules.js`); `sentToday(state, now)` and `markSkipped(state, id, why, now)` (`reel-style3.js`, unchanged).
- Produces (`carousel/list.js`):
  - `THEMES` (parsed `themes.json`), `MIN_ITEMS = 5`, `MAX_ITEMS = 8`, `PRODUCT_DAYS = 60`, `THEME_DAYS = 30`.
  - `recentProducts(state, now = Date.now()) -> Set<string>`: every id in `state.used[].products` whose entry's `at` is within 60 days. An entry without `products` (the old format) adds nothing.
  - `themeOrder(themes, state, now = Date.now()) -> theme[]`. It drops:
    - themes whose id is in `state.used` or `state.skipped` with `at` within 30 days;
    - themes with a `months` array that does not contain the current Israel month (`Asia/Jerusalem`).

    In-season themes (those with `months`) come first. Then themes are sorted by last use (`used`/`skipped` `at`), oldest first; never used counts as 0. Ties keep file order.
  - `markList(state, themeId, productIds: string[], now = Date.now(), auto = true) -> state`: appends `{id: themeId, at: now, auto, products: productIds.map(String)}` to `used` and keeps the last 500. This one entry is why `sentToday` keeps working unchanged.
  - `pickPerType(types: [{he, q}], search: (q) => Promise<product[]>, { recent = new Set(), log = () => {} }) -> Promise<[{type, p}]>`. Types are searched one after another, in order. For each type it keeps the top-sold product that:
    - is not in `recent`;
    - was not picked for an earlier type;
    - has `carouselWeakness(p) === null`.

    A type with no qualifier, or whose search rejects, is left out (and logged).
  - `linksPost(title: string, products: [{name, link}]) -> string`: `title + "\n\n" + products.map((x, i) => `${i + 1}. ${x.name} – ${x.link}`).join("\n")`. The dash is U+2013.

`carousel/themes.json` content: an array of themes, each `{id, title, send, emoji, months?, types: [{he, q}]}`. Ship exactly these 10 (the 100+ list is a later owner-approval step, not this plan):

```json
[
 {"id":"car","title":"דברים שאתם חייבים לאוטו שלכם","send":"ושלחו למי שהאוטו שלו צריך שדרוג","emoji":"🚗","types":[
  {"he":"מסך מהירות לדשבורד","q":"car hud head up display speed"},{"he":"משאבת אוויר לצמיגים","q":"portable tire inflator cordless"},
  {"he":"מחזיק מגנטי שמטעין","q":"magnetic wireless car charger mount"},{"he":"ג'ל לניקוי פתחי מיזוג","q":"car cleaning gel"},
  {"he":"מטריית שמש לשמשה","q":"car windshield sun shade umbrella"},{"he":"ממלא רווח ליד המושב","q":"car seat gap filler"},
  {"he":"פס תאורה לדשבורד","q":"car interior ambient light strip"},{"he":"ארגונית לתא המטען","q":"car trunk organizer"},
  {"he":"ארגונית למושב האחורי","q":"car back seat organizer"},{"he":"שואב אבק לאוטו","q":"cordless car vacuum cleaner"},
  {"he":"וו למשענת הראש","q":"car headrest hook"},{"he":"מרחיב למחזיק כוסות","q":"car cup holder expander"}]},
 {"id":"kitchen","title":"דברים שאתם חייבים למטבח שלכם","send":"ושלחו למי שמבשל הכי הרבה בבית","emoji":"🍳","types":[
  {"he":"מכסי סיליקון נמתחים","q":"silicone stretch lids"},{"he":"קוצץ ירקות","q":"vegetable chopper"},
  {"he":"מתז שמן","q":"oil sprayer bottle kitchen"},{"he":"מסננת לכיור","q":"sink drain strainer"},
  {"he":"קופסאות סידור למקרר","q":"fridge organizer bins"},{"he":"מתלה תבלינים","q":"spice rack organizer"},
  {"he":"מקציף חלב","q":"electric milk frother handheld"},{"he":"מסננת שנתפסת על סיר","q":"clip on pot strainer"},
  {"he":"שקיות סיליקון לאוכל","q":"reusable silicone food bags"},{"he":"מדף מתחת לכיור","q":"under sink organizer"},
  {"he":"מספריים לעשבי תיבול","q":"herb scissors 5 blades"}]},
 {"id":"office","title":"דברים שאתם חייבים לפינת העבודה שלכם","send":"ושלחו למי שעובד מהבית","emoji":"💻","types":[
  {"he":"מעמד למחשב נייד","q":"laptop stand aluminum"},{"he":"מנורת מסך","q":"monitor light bar"},
  {"he":"קופסה לכבלים","q":"cable management box"},{"he":"משטח שולחן","q":"desk mat leather"},
  {"he":"מגש כבלים מתחת לשולחן","q":"under desk cable tray"},{"he":"משענת לפרק כף היד","q":"keyboard wrist rest"},
  {"he":"מעמד לאוזניות","q":"headphone stand"},{"he":"הדום לרגליים","q":"under desk foot rest"},
  {"he":"מגירה מתחת לשולחן","q":"under desk drawer organizer"},{"he":"מפצל USB-C","q":"usb c hub"}]},
 {"id":"bathroom","title":"דברים שאתם חייבים לאמבטיה שלכם","send":"ושלחו למי שעובר דירה","emoji":"🛁","types":[
  {"he":"מדף מקלחת בלי קידוח","q":"shower caddy no drilling"},{"he":"מתקן מברשות שיניים","q":"wall mounted toothbrush holder"},
  {"he":"מלכודת שיער לניקוז","q":"shower drain hair catcher"},{"he":"מסנן לראש מקלחת","q":"shower head filter"},
  {"he":"תאורת לילה לאסלה","q":"toilet night light motion sensor"},{"he":"מתקן סבון אוטומטי","q":"automatic soap dispenser"},
  {"he":"מתקן משחת שיניים","q":"toothpaste dispenser wall"},{"he":"שטיח אמבטיה סופג","q":"diatomite bath mat"},
  {"he":"מתלה מגבות בלי קידוח","q":"adhesive towel rack"},{"he":"מחזיק סכין גילוח","q":"razor holder suction"}]},
 {"id":"kids","title":"דברים שאתם חייבים לחדר הילדים שלכם","send":"ושלחו להורים שמחפשים רעיונות","emoji":"🧸","types":[
  {"he":"מנורת לילה מקרינה כוכבים","q":"star projector night light kids"},{"he":"סל אחסון לצעצועים","q":"toy storage basket"},
  {"he":"לוח ציור מגנטי","q":"magnetic drawing board kids"},{"he":"כיסויים לשקעים","q":"outlet covers baby safety"},
  {"he":"מנורת שולחן לילדים","q":"kids desk lamp"},{"he":"מדף שנתפס על המיטה","q":"bedside shelf clip on"},
  {"he":"ווי קיר לילדים","q":"kids wall hooks"},{"he":"שעון מעורר לילדים","q":"kids alarm clock sleep trainer"},
  {"he":"לוח פעילות לפעוטות","q":"busy board toddler"},{"he":"מנעול לארונות","q":"child safety cabinet lock"}]},
 {"id":"travel","title":"דברים שאתם חייבים לטיסה הבאה שלכם","send":"ושלחו למי שכבר סגר טיסה","emoji":"✈️","types":[
  {"he":"קוביות אריזה","q":"packing cubes"},{"he":"כרית צוואר","q":"memory foam neck pillow"},
  {"he":"משקל למזוודה","q":"luggage scale digital"},{"he":"מתאם חשמל לחו\"ל","q":"universal travel adapter"},
  {"he":"בקבוקוני סיליקון לטיולים","q":"silicone travel bottles"},{"he":"מחזיק טלפון למטוס","q":"airplane phone holder"},
  {"he":"שקיות ואקום לבגדים","q":"travel compression bags"},{"he":"רצועה למזוודה","q":"luggage strap"},
  {"he":"נרתיק לדרכון","q":"passport holder wallet"},{"he":"שקיות לנעליים","q":"travel shoe bags"}]},
 {"id":"students","title":"דברים שאתם חייבים לשנת הלימודים שלכם","send":"ושלחו לסטודנטים שאתם מכירים","emoji":"🎒","months":[8,9,10],"types":[
  {"he":"מעמד לספר","q":"book stand reading"},{"he":"מרקרים בצבעי פסטל","q":"pastel highlighters"},
  {"he":"קלמר גדול","q":"large capacity pencil case"},{"he":"מדבקות סימון","q":"sticky index tabs"},
  {"he":"מדפסת כיס","q":"mini thermal printer"},{"he":"מנורה עם תפס","q":"clip on desk lamp"},
  {"he":"טיימר ללמידה","q":"pomodoro timer cube"},{"he":"תיק לכבלים","q":"cable organizer bag"},
  {"he":"נרתיק למחשב נייד","q":"laptop sleeve"},{"he":"מארגן שולחן","q":"desk organizer"}]},
 {"id":"winter","title":"דברים שאתם חייבים לחורף שלכם","send":"ושלחו למי שתמיד קר לו","emoji":"❄️","months":[11,12,1,2],"types":[
  {"he":"מחמם ידיים נטען","q":"rechargeable hand warmer"},{"he":"כפפות למסך מגע","q":"touchscreen gloves"},
  {"he":"חוסם רוח לדלת","q":"door draft stopper"},{"he":"שמיכה עם שרוולים","q":"wearable blanket hoodie"},
  {"he":"גרבי צמר","q":"thermal wool socks"},{"he":"מטרייה נגד רוח","q":"windproof umbrella automatic"},
  {"he":"כיסוי לבקבוק חם","q":"hot water bottle cover"},{"he":"מכנסי פליז","q":"fleece lined leggings"},
  {"he":"מגבת שיער מיקרופייבר","q":"microfiber hair towel wrap"},{"he":"נעלי בית חמות","q":"warm house slippers"}]},
 {"id":"cleaning","title":"דברים שאתם חייבים לניקיון הבית שלכם","send":"ושלחו למי שמנקה הכי הרבה בבית","emoji":"🧽","types":[
  {"he":"מברשת ניקוי חשמלית","q":"electric spin scrubber"},{"he":"מגב חלונות מגנטי","q":"magnetic window cleaner"},
  {"he":"מסיר מוך","q":"electric lint remover"},{"he":"מברשת לחריצים","q":"gap cleaning brush"},
  {"he":"מגב עם מתז","q":"spray mop"},{"he":"מקלות לניקוי ניקוזים","q":"drain cleaning sticks"},
  {"he":"מברשת לרובה","q":"grout cleaning brush"},{"he":"מנקה אבק נמתח","q":"extendable duster"},
  {"he":"מטליות מיקרופייבר","q":"microfiber cleaning cloths"},{"he":"מברשת לנעליים","q":"sneaker cleaning brush"}]},
 {"id":"pets","title":"דברים שאתם חייבים לכלב או לחתול שלכם","send":"ושלחו למי שיש לו כלב או חתול","emoji":"🐾","types":[
  {"he":"רולר להסרת שיער","q":"pet hair remover roller"},{"he":"מזרקת מים לחתול","q":"cat water fountain"},
  {"he":"קערת האכלה איטית","q":"slow feeder dog bowl"},{"he":"משטח ליקוק","q":"dog lick mat"},
  {"he":"כפפת סירוק","q":"pet grooming glove"},{"he":"מתקן שקיות לטיולים","q":"dog poop bag dispenser"},
  {"he":"משטח גירוד מקרטון","q":"cat scratcher cardboard"},{"he":"כיסוי מושב לכלב","q":"dog car seat cover"},
  {"he":"משייף ציפורניים","q":"pet nail grinder"},{"he":"צעצוע אינטראקטיבי לחתול","q":"interactive cat toy"}]}
]
```

- [ ] **Step 1: Write the failing tests** in `test/carousel-list.test.js`:
  - **themes.json shape:** exactly 10 themes with unique ids matching `/^[a-z]+$/`. Each theme has a non-empty `title` and `emoji`. `send` starts with `"ושלחו ל"`. There are 10-16 `types`, each with a non-empty `he` and an ASCII `q` (`/^[\x20-\x7e]+$/`). `months`, when present, holds integers 1..12.
  - **themeOrder:** `now = Date.UTC(2026, 11, 15, 8)`.
    - With an empty state, `winter` comes first. `students` (months 8-10) is absent. `car` comes before `kitchen` (file order).
    - With `{used: [{id: "car", at: now - 29*864e5}]}`, there is no `car`.
    - With `{skipped: [{id: "kitchen", at: now - 10*864e5}]}`, there is no `kitchen` (Review Focus 4).
    - With `car` used 31 days ago, `car` is present but after every never-used non-seasonal theme.
    - In July (`Date.UTC(2026, 6, 1)`), there is no `winter`.
  - **recentProducts:** with entries `{id:"car", at: now-59d, products:["1","2"]}`, `{id:"kitchen", at: now-61d, products:["3"]}` and the old-format `{id:"999", at: now-1d, auto:true}`, the result is exactly `Set {"1","2"}`. With `sentToday` from `reel-style3.js`, `sentToday(markList({used:[{id:"999", at: now, auto: true}]}, "car", [1,2], now), now) === 2` (Review Focus 5).
  - **markList:** appends `{id:"car", at: now, auto: true, products: ["1","2"]}` from ids `[1,2]`.
  - **pickPerType:** `search` is a fake map from `q` to products.
    - Type A: `{id 1, sold 5000, 98%}`, `{id 2, sold 9000, 90%}`, `{id 3, sold 3000, 97%}` → id 1 (2 fails the rating).
    - Type B: `{id 1, sold 8000, 99%}`, `{id 4, sold 2000, 96%}` → id 4, since 1 is taken (Review Focus 2).
    - Type C: only `{id 5, sold 999, 99%}` → left out.
    - Type D: search rejects → left out.
    - Type E: `{id 6, 4000, 99%}` with `recent = new Set(["6"])` → left out.

    The result is `[{type: A, p: id1}, {type: B, p: id4}]`, in order.
  - **linksPost:** `linksPost("7 דברים שאתם חייבים לאוטו שלכם", [{name:"מסך מהירות לדשבורד", link:"https://s.click.aliexpress.com/e/_a"}, {name:"משאבה", link:"https://s.click.aliexpress.com/e/_b"}]) === "7 דברים שאתם חייבים לאוטו שלכם\n\n1. מסך מהירות לדשבורד – https://s.click.aliexpress.com/e/_a\n2. משאבה – https://s.click.aliexpress.com/e/_b"`.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-list.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `carousel/themes.json` (content above) and `carousel/list.js` with the signatures above. Read the JSON like `write.js` reads `examples.json`.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add carousel/themes.json carousel/list.js test/carousel-list.test.js && git commit -m "feat(carousel): 10 list themes, theme order, one product per type, links post"`

---

### Task 3: One vision call: a photo and a crop box per product

**Files:**
- Replace: `carousel/vision.js`. `pickShots` goes away.
- Replace: `test/carousel-vision.test.js`

**Interfaces:**
- Consumes: `geminiAny`, `SCRIPT_MODELS` (`reel-style3.js`); `deps.gemini` replaces `geminiAny` in tests (same pattern as today).
- Produces:
  - `MIN_CROP_SIDE = 450`.
  - `pickPhotos(theme, cands: [{type: {he, q}, p, images: [{jpeg, w, h}]}], deps = {}) -> Promise<[{k, img, box: [ymin, xmin, ymax, xmax], what, surprise}]>`. `k` is the index into `cands`. The result holds only valid picks, sorted by `surprise` from high to low. It makes exactly **one** Gemini call.
  - `cropBox(jpeg: Buffer, w: number, h: number, box) -> Promise<Buffer>`. It is a JPEG of `extract({left: round(xmin*w/1000), top: round(ymin*h/1000), width: round((xmax-xmin)*w/1000), height: round((ymax-ymin)*h/1000)})`.

**The call:**
- Each image is resized to width 384, as today. An image that is not readable is left out of the prompt and keeps its index.
- Parts are `[{text: prompt}, ...for each candidate k and photo j: {text: "product k photo j"}, {inlineData}]`.
- `generationConfig`: `responseMimeType: "application/json"`, `temperature: 0.2`, and `responseJsonSchema` = `{items: [{product: int, photo: int, box: int[4], what: string, surprise: int}]}`.
- The prompt must state, in English:
  - the theme title;
  - each candidate's `type.he` and `product_title`;
  - "one photo per product: shows the product clearly, best in use";
  - "no seller text, logos, collages, size charts or banners in the box; if text sits at an edge, the box leaves it out; if no clean photo exists, use photo -1";
  - "box is [ymin, xmin, ymax, xmax] on a 0-1000 scale of the photo";
  - "what = one short English sentence of what the cropped photo shows";
  - "surprise = 1-10, how surprising and useful this product is to an Israeli buyer".

**Validation:** a pick is kept only if all of these hold:
- `product` is an integer index not seen before (the first one wins);
- `photo` is a valid index of a readable image of that product;
- `box` is 4 integers within 0..1000 with `ymin < ymax` and `xmin < xmax`;
- the crop's short side in source pixels is ≥ `MIN_CROP_SIDE`;
- `what` is non-empty.

An answer that is not JSON returns `[]`.

- [ ] **Step 1: Write the failing tests.** Helpers: a sharp-made `jpeg(w, h)`, and a `fake(...answers)` that records `calls` as in today's vision test. Two candidates with 2 photos of 1000×800 each.
  - Picks `{product:0, photo:1, box:[0,0,1000,1000], what:"pump on a tyre", surprise:6}` and `{product:1, photo:0, box:[100,200,900,800], what:"x", surprise:9}` → result `k` order `[1, 0]`, and `d.calls.length === 1`. There are 4 `inlineData` parts, and the text parts include `"product 1 photo 0"`.
  - Dropped picks:
    - `photo: -1`;
    - `photo: 5`;
    - `box: [500, 0, 400, 1000]`;
    - a repeated `product` (the first is kept);
    - `box: [0,0,500,500]` on an 800×800 photo (400 px < 450);
    - an empty `what`.
  - A non-JSON answer (`{candidates:[{content:{parts:[{text:"nope"}]}}]}`) returns `[]`.
  - `cropBox(jpeg(1000, 800), 1000, 800, [100, 200, 600, 700])` gives a JPEG of 500×400 (checked with `sharp(...).metadata()`).
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-vision.test.js`. Expected: FAIL (`pickPhotos` is not exported).
- [ ] **Step 3: Implement** `pickPhotos` and `cropBox` in `carousel/vision.js`, as specified above.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add carousel/vision.js test/carousel-vision.test.js && git commit -m "feat(carousel): one Gemini call picks a photo and crop for every product"`

---

### Task 4: Writing the list texts

**Files:**
- Replace: `carousel/write.js`, `carousel/examples.json`, `test/carousel-write.test.js`

**Interfaces:**
- Consumes: `listProblems(o, n)` and `BANNED` (Task 1); `geminiAny`, `SCRIPT_MODELS`.
- Produces: `writeList(theme, picks: [{type: string, title: string, what: string}], { examples = EXAMPLES, feedback, deps = {} } = {}) -> Promise<{items: [{name, line}], line: string, tags: string[]} | {errors: string[]}>`.
  - The flow is the same loop as today's `writeCarousel`: up to 2 tries. Each try is one write call (temperature 0.7), then `listProblems`. When that is clean, one checker call follows (temperature 0.1, `{ok, problems}`).
  - Any problem feeds the next try as `An earlier answer was rejected for: ...`.
  - A thrown Gemini error is rethrown.
  - Values are trimmed on return.

`carousel/examples.json` becomes one approved example: `[{"theme": "car", "title": "7 דברים שאתם חייבים לאוטו שלכם", "items": [the 7 pairs from Task 1], "send": "ושלחו למי שהאוטו שלו צריך שדרוג"}]`.

**The write prompt** must contain:
- the full title;
- for each pick, in order: `product i: type <type>, title <title>, the photo shows: <what>`;
- the examples JSON;
- these rules, in English:
  - plural address, plain natural Hebrew, a friend recommending, no humor;
  - `name` is at most 5 words, understandable to someone who does not know the product;
  - `line` is at most 12 words: what the product does for you, **as seen in its photo**; no technical numbers, no superlatives, no price, no "sold", no emoji, no hashtags;
  - the banned phrases;
  - `line` (the caption) is one opening sentence, not a label;
  - `tags` are 1-5 Hebrew one-word hashtags without `#`.
- Answer JSON: `{items: [{name, line}] (exactly n), line, tags}`.

**The checker prompt** must contain the same facts and rules, plus "flag a line that does not match what its photo shows", "check grammar and natural Hebrew", and the texts.

- [ ] **Step 1: Write the failing tests** (the fake gemini as today; the theme is `THEMES[0]`; 5 picks with `what: "w1".."w5"`):
  - A good answer, then `{ok: true, problems: []}` → returns `items`/`line`/`tags`, with 2 calls. The first prompt includes `w3` and `7 דברים שאתם חייבים לאוטו שלכם` (from the examples). The checker prompt includes `w5`.
  - The first answer has `"גלו"` in item 2 → the second write prompt includes `item2.line: banned` → the clean answer and checker ok → returns, with 3 calls.
  - The checker says `{ok:false, problems:["line 3 does not match the photo"]}` twice → `{errors}` where `errors[0]` matches `/^checker: line 3/`, with 4 calls.
  - The answer has 4 items for 5 picks twice → `{errors}` matching `/items: needs exactly 5/`, with 2 calls (no checker).
  - `deps.gemini` throws `Object.assign(new Error("429"), {gemini: true})` → `writeList` rejects with that error.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-write.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `writeList` and the new `examples.json`.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add carousel/write.js carousel/examples.json test/carousel-write.test.js && git commit -m "feat(carousel): Gemini writes and checks the list names and lines"`

---

### Task 5: The list slide template

**Files:**
- Replace: `carousel/template.js`, `test/carousel-render.test.js`. `carousel/render.js` is unchanged.

**Interfaces:**
- Consumes: `carousel/assets/panda-thumb.png`, `carousel/assets/panda-bags.png`; the fixtures `test/fixtures/{cover,salad,melon,jars}.jpg`.
- Produces: `slidesHtml({ number, title, emoji, items: [{name, line, img}], send }) -> string[]`, of length `items.length + 2`.
  - `number === items.length`; `title` is the theme title without the number.
  - It throws when `items.length` is outside 5..8.
  - All text is escaped, with the existing `esc`.

**Exact look.** Copied from the approved `mk.py`. Keep today's font line: system Heebo first, then the local file.

Shared CSS:
```
@font-face{font-family:HeeboFile;src:url('<~/Library/Fonts/Heebo-VariableFont_wght.ttf>');font-weight:100 900}
*{margin:0;box-sizing:border-box}html,body{width:1080px;height:1350px;overflow:hidden}
body{font-family:Heebo,HeeboFile,sans-serif;direction:rtl;position:relative;padding:56px 64px}
.brand{display:flex;align-items:center;gap:12px;font-size:30px;font-weight:700}
.brand img{width:52px;height:52px;border-radius:50%}
.pill{display:inline-block;background:#141414;color:#FFD23F;font-weight:800;font-size:30px;padding:10px 26px;border-radius:999px}
```

Each page is `<!doctype html><html lang=he dir=rtl><head><meta charset=utf-8><style>CSS body{background:BG;color:FG}</style></head><body>` + `<div class=brand><img src=panda-thumb>פנדה דילים</div>` + the body. FG is `#141414` everywhere; on the cover the brand div gets `style="color:#fff"`.

- **Cover.** BG `#141414`.
  - Number and title: `<div style="position:absolute;top:150px;right:64px;left:64px">` holding
    - `<div style="font-size:400px;font-weight:900;color:#FFD23F;line-height:.85">N</div>`
    - `<div style="font-size:104px;font-weight:900;line-height:1.02;color:#fff;text-wrap:balance">TITLE</div>`
  - Emoji: `<div style="position:absolute;bottom:120px;left:50px;font-size:380px;line-height:1;transform:scaleX(-1)">EMOJI</div>`
  - Swipe: `<div style="position:absolute;bottom:56px;right:64px" class=pill>החליקו →</div>`
- **Item i (1-based).**
  - `yellow = i % 2 === 0`. BG is `#FFD23F` when yellow, else `#FFF6E6`. The circle is `#141414`/`#FFD23F` when yellow, else `#FFD23F`/`#141414`.
  - Card: `<div style="position:absolute;top:140px;right:64px;left:64px;height:760px;background:#fff;border:7px solid #141414;border-radius:36px;box-shadow:14px 14px 0 #141414;overflow:hidden;transform:rotate(R deg)">` with `R = i % 2 ? -1.2 : 1.2`, holding `<img src=IMG style="position:relative;width:100%;height:100%;object-fit:cover">`.
  - Circle: `<div style="position:absolute;top:96px;left:44px;width:190px;height:190px;border-radius:50%;background:NUMBG;color:NUMFG;border:7px solid #141414;display:flex;align-items:center;justify-content:center;font-size:130px;font-weight:900;line-height:1">i</div>`
  - Text: `<div style="position:absolute;top:950px;right:64px;left:64px">` holding
    - `<div style="font-size:74px;font-weight:900;line-height:1.05;text-wrap:balance">NAME</div>`
    - `<div style="font-size:40px;font-weight:500;line-height:1.3;margin-top:18px;text-wrap:balance">LINE</div>`
- **Close.** BG `#FFF6E6`.
  - Text: `<div style="position:absolute;top:200px;right:64px;left:64px">` holding
    - `<div style="font-size:96px;font-weight:900;line-height:1.05;text-wrap:balance">כל הקישורים למוצרים <span style="background:#FFD23F;padding:0 12px">נמצאים בביו</span></div>`
    - `<div style="font-size:46px;font-weight:600;margin-top:40px;line-height:1.35">שמרו את הפוסט 🔖<br>SEND</div>`
  - Panda: `<img src=panda-bags style="position:absolute;bottom:90px;left:80px;width:440px;border-radius:50%">`

- [ ] **Step 1: Write the failing tests.** `spec` has 7 items. The images cycle through the 4 fixtures. Item 1's name is `"מחזיק <מגנטי> & מטען"`, the emoji is `🚗`, the title is `"דברים שאתם חייבים לאוטו שלכם"`, and `send` is `"ושלחו למי שהאוטו שלו צריך שדרוג"`.
  - The result has 9 slides. Every slide includes `פנדה דילים` and `panda-thumb.png`.
  - The cover includes `background:#141414`, `>7<`, the title, `🚗` and `החליקו →`. It includes **no** item name and no fixture file name (Review: the cover reveals nothing).
  - Slide 2 (item 1) includes `background:#FFF6E6`, `rotate(-1.2deg)` and `>1<`. Slide 3 includes `background:#FFD23F` on the body and `rotate(1.2deg)`.
  - No slide includes `₪`, `כבר קנו`, `1/9` or `class=dots`.
  - The close slide includes `נמצאים בביו</span>`, `שמרו את הפוסט 🔖`, the send line and `panda-bags.png`.
  - Escaping: the output includes `&lt;מגנטי&gt;` and `&amp;`, and not `<מגנטי>`.
  - `slidesHtml` with 4 items or with 9 items throws.
  - `renderSlides(spec, tmp, {chrome})` (skipped without Chrome, as today) writes `slide1.jpg`..`slide9.jpg`, each a JPEG of 1080×1350.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-render.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `slidesHtml` in `carousel/template.js` with the exact markup above.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS, and the Chrome render test runs on the Mac.
- [ ] **Step 5: Look at the slides.** Render the test spec once, with the car example's 7 names and lines and the fixtures, into the scratchpad. Open `slide1.jpg`, `slide3.jpg` and `slide9.jpg` next to `docs/list-carousel-example/slide1.jpg`, `slide3.jpg` and `slide9.jpg`. Layout, sizes, colors and tilt must match; only the photos differ.
- [ ] **Step 6: Commit.** `git add carousel/template.js test/carousel-render.test.js && git commit -m "feat(carousel): list slide template in the approved look"`

---

### Task 6: Publish press covers three places: Instagram, Facebook, the Telegram group

**Files:**
- Modify: `reels.js`: the `publishing` helper, `onCarousel`, and the `createReelsHandler` params.
- Modify: `carousel/list.js`: add `postLinks`.
- Modify: `bot.js:101`: `export const OUR_GROUP_ID`.
- Modify: `index.js:36-48`: the wiring.
- Create: `supabase/carousel-list.sql`
- Test: `test/reels.test.js` (the carousel section), `test/carousel-list.test.js`

**Interfaces:**
- Consumes: `linksPost` (Task 2); the draft row with `texts.title` and `products: [{id, name, link}]`. Task 7 writes these.
- Produces:
  - `postLinks(draft, { api, chatId }) -> Promise<{id: number}>` in `carousel/list.js`.
    - Without `api` it throws `Error("DEALS_BOT_TOKEN is missing")`.
    - Otherwise it calls `api.sendMessage(chatId, linksPost(draft.texts.title, draft.products), { link_preview_options: { is_disabled: true } })` and returns `{id: message_id}`.
  - `createReelsHandler({..., postLinks = null})`. Here `postLinks(draft) -> Promise<{id}>`.
  - In `reels.js`: `CAROUSEL_PLACES = { instagram: "אינסטגרם", facebook: "פייסבוק", telegram: "ערוץ הטלגרם" }`. `publishing({..., places = PLATFORMS})`:
    - `only` may be a comma list: `names = only ? only.split(",") : Object.keys(places)`;
    - every label uses `places[p]`;
    - the retry is `failed.length === names.length ? retryOf(only) : failed.length ? retryOf(failed.join(",")) : null`. A reel's two-platform behavior is unchanged.
  - The carousel's go: from the set of names (all three, or the retry list), it runs both of these in parallel and merges their results:
    - `publishCarousel(draft.image_urls, draft.caption, draft.alts, { only })` once, when the set holds Instagram and/or Facebook. `only` is `null` when it holds both, else the one.
    - `postLinks(draft)` when the set holds `telegram`. A throw becomes `{ok: false, error: e.message}`. A missing `postLinks` becomes `{ok: false, error: "לא מוגדר"}`.
  - The retry data is `cpub#<id>:<p1,p2>` or `cpub#<id>:all`. Every part must be a key of `CAROUSEL_PLACES`, or else the press answers `""` and nothing runs.
  - `index.js` passes `postLinks: (d) => postLinks(d, { api: process.env.DEALS_BOT_TOKEN ? new Api(process.env.DEALS_BOT_TOKEN) : null, chatId: OUR_GROUP_ID })`.
- `supabase/carousel-list.sql`: `alter table public.carousel_drafts add column if not exists theme text, add column if not exists products jsonb;`

- [ ] **Step 1: Write the failing tests.**
  - In `test/reels.test.js`: `fakeDrafts` rows get `texts: {title: "7 דברים"}` and `products: [{name:"א", link:"L"}]`, and `withCarousel` passes `postLinks`, a fake that records its drafts and returns `{id: 5}`.
    - Existing test "cpub#7 claims ...": `publishCarousel` gets `opts: { only: null }` as before, `postLinks` is called once with the row, and the last message matches `/אינסטגרם: פורסם[\s\S]*פייסבוק: פורסם[\s\S]*ערוץ הטלגרם: פורסם/`.
    - Only the group fails: the retry button is `cpub#7:telegram`. Pressing it calls `postLinks` again and `publishCarousel` not at all.
    - Instagram and the group fail: the retry is `cpub#7:instagram,telegram`. Pressing it calls `publishCarousel` once with `{only: "instagram"}` and `postLinks` once, and Facebook is not redone (Review Focus 1).
    - All three fail: the retry is `cpub#7:all`.
    - Without `postLinks`: the message has `ערוץ הטלגרם: נכשל (לא מוגדר)`.
    - `cpub#7:bogus` and `cpub#7:instagram,bogus` do nothing.
    - All existing reel (`pub`/`skip`) tests pass unchanged.
  - In `test/carousel-list.test.js`:
    - `postLinks(draft, {api: null})` rejects with `/DEALS_BOT_TOKEN/`.
    - With a fake api it calls `sendMessage("-1004397097299", linksPost(...), {link_preview_options: {is_disabled: true}})` and returns `{id}`.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/reels.test.js test/carousel-list.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the `reels.js` changes, `postLinks`, the `bot.js` export, the `index.js` wiring and the SQL file, as specified above.
- [ ] **Step 4: Run all tests.** Run: `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add reels.js carousel/list.js bot.js index.js supabase/carousel-list.sql test/reels.test.js test/carousel-list.test.js && git commit -m "feat(carousel): publish also posts the links to the Telegram group, retry only what failed"`

---

### Task 7: The daily job runs the list carousel

**Files:**
- Modify (rewrite `main` and its helpers): `scripts/daily-carousel.js`
- Modify: `carousel/job.js`. Keep `photoUrls`, `draftKey`, `BUDGET_MS`, `overBudget`, `failureKind`. Remove `skipList`, `trustOf`, `jobFormat`. Add `allShort`.
- Modify: `carousel/rules.js`. Remove `FORMATS`, `formatFor`, `teasers`, `textProblems`, `MAX_COVER_WORDS`, and their tests.
- Modify: `.github/workflows/daily-carousel.yml`
- Test: `test/carousel-job.test.js`, `test/carousel-rules.test.js`

**Interfaces:**
- Consumes:
  - `THEMES`, `themeOrder`, `recentProducts`, `markList`, `pickPerType`, `linksPost`, `MIN_ITEMS`, `MAX_ITEMS` (Task 2);
  - `pickPhotos`, `cropBox` (Task 3); `writeList` (Task 4); `slidesHtml` via `renderSlides(spec, out)` (Task 5);
  - `caption`, `alts` (Task 1); `markSkipped`, `sentToday`, `geminiAny` (`reel-style3.js`);
  - `searchProducts`, `shortenLinks` (`aliexpress.js`); `carouselStore()`.
- Produces: `allShort(products) -> boolean` in `carousel/job.js`. It is true only when every `promotion_link` starts with `https://s.click.aliexpress.com/`.

**The run.** Constants: `MAX_VISION_CALLS = 2`, `PHOTOS_PER_PRODUCT = 6`. Keep the existing `gemini` wrapper, `geminiStop`, `note`, the stations, `late()`, the dry/auto handling and the top-of-file env comment (updated).
1. **Already sent today.** If `auto && !CAROUSEL_THEME && !dry && sentToday(state) >= 1`: done, as today.
2. **Themes.** Use `CAROUSEL_THEME` (an id; unknown → throw `theme <id> not found`) as the only theme. Otherwise use `themeOrder(THEMES, state)`. `recent = recentProducts(state)`.
3. **Pick, theme by theme** (station `pick`). For each theme, while not `late()` and with fewer than `MAX_VISION_CALLS` vision calls:
   - `cands = await pickPerType(theme.types, (q) => searchProducts(q, { lang: "EN", shorten: false }), { recent, log })`. Fewer than `MIN_ITEMS` → log and go to the next theme. This costs no Gemini call.
   - Download each candidate's `photoUrls(p, PHOTOS_PER_PRODUCT)` with today's `photos()` helper.
   - `picks = (await pickPhotos(theme, cands, deps)).slice(0, MAX_ITEMS)`. Gemini errors go to `geminiStop(e, "pick")`.
   - `picks.length < MIN_ITEMS` → `skipTheme(theme.id, "only N good photos")` and go to the next theme.
   - Otherwise crop every pick with `cropBox` to `<out>/<theme.id>/item<i>.jpg` and stop looking.
4. **Nothing found.** Note `לא נמצא היום נושא עם 5 מוצרים טובים, אין קרוסלה.`
5. **Write** (station `write`). `w = await writeList(theme, picks.map(({k, what}) => ({ type: cands[k].type.he, title: cands[k].p.product_title, what })), { deps })`.
   - Gemini errors → `geminiStop(e, "write")`.
   - `w.errors` → `skipTheme(theme.id, w.errors[0])` and note `הטקסטים לרשימה "<full title>" לא עברו את הבדיקות, אז לא בניתי קרוסלה. (<first 3 errors, ≤400 chars>)`.
6. **Links.** `linked = await shortenLinks(picks.map(({k}) => cands[k].p))`. If `!allShort(linked)`, note `קישורי השותפים לא נוצרו, אין קרוסלה היום.` and stop, with no state change (Review Focus 3).
7. **Render** (station `render`). `title = `${picks.length} ${theme.title}``. Call `renderSlides({ number: picks.length, title: theme.title, emoji: theme.emoji, items: w.items.map((t, i) => ({ ...t, img: cropPath[i] })), send: theme.send }, out)`. Write `caption.txt`, plus `picks.json` and `texts.json` under `<out>/<theme.id>/`. In dry mode, stop here.
8. **Preview** (station `preview`).
   - `products = linked.map((p, i) => ({ id: String(p.product_id), name: w.items[i].name, link: p.promotion_link }))`.
   - `store.uploadImages(draftKey(theme.id, run), slides)`.
   - `saveDraft({ theme: theme.id, texts: { title, items: w.items, send: theme.send }, caption: caption(w), alts: alts(title, w.items), image_urls, products })`.
   - `sendMediaGroup` with all the slides.
   - `sendMessage(owner, caption(w) + "\n\n" + linksPost(title, products), { link_preview_options: { is_disabled: true }, reply_markup: <the cpub/cskip buttons as today> })`.
   - `setPreview`, then `markList(state, theme.id, products.map((x) => x.id), Date.now(), auto)`. Write it only after the owner has the message.
   - `sent=true` to `GITHUB_OUTPUT`; the AURA approvals row with `title` (as today); `purgeOld`.

`skipTheme(id, why)`: does nothing in a dry run or a forced-theme run. Otherwise it writes `markSkipped(state, id, why)` and `skipped=true`, like today's `skip`. The reels state file is no longer read.

**Workflow** (`.github/workflows/daily-carousel.yml`):
- Rename the `product` input to `theme` ("Make the list for this theme id (empty: the next theme)") and set `CAROUSEL_THEME: ${{ inputs.theme }}`.
- Drop the `reels-state.json` restore step and `REELS_STATE`.
- In the font step, add `sudo apt-get install -y fonts-noto-color-emoji` and `fc-list | grep -qi "Noto Color Emoji" || { echo "emoji font not installed"; exit 1; }`. The cover emoji and 🔖 need it on Linux.
- Artifacts: `carousel-out/*.jpg`, `carousel-out/*.txt`, `carousel-out/*/picks.json`, `carousel-out/*/texts.json`, `carousel-out/*/item*.jpg`.
- Update the header comment ("list carousel, 7-10 slides").

- [ ] **Step 1: Write the failing tests.** In `test/carousel-job.test.js`:
  - `allShort([{promotion_link:"https://s.click.aliexpress.com/e/_a"}]) === true`;
  - `allShort([{promotion_link:"https://s.click.aliexpress.com/e/_a"}, {promotion_link:"https://www.aliexpress.com/item/1.html?aff=" + "x".repeat(900)}]) === false`;
  - `allShort([{}]) === false`.

  Remove the tests of `skipList`, `trustOf`, `jobFormat`, `formatFor`, `teasers` and `textProblems`.
- [ ] **Step 2: Run and see them fail.** Run: `node --test test/carousel-job.test.js`. Expected: FAIL (`allShort` is not exported).
- [ ] **Step 3: Implement** `allShort`, remove the dead exports, rewrite `scripts/daily-carousel.js` as in "The run", and update the workflow.
- [ ] **Step 4: Run all tests and check the script parses.** Run: `npm test && node --check scripts/daily-carousel.js && grep -rn "pickShots\|writeCarousel\|teasers\|trustOf\|skipList\|jobFormat\|formatFor" --include=*.js . | grep -v node_modules`. Expected: tests PASS, and grep prints nothing.
- [ ] **Step 5: Dry run on the Mac, if `.env` has the keys.** Run: `CAROUSEL_DRY=true CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node --env-file-if-exists=.env scripts/daily-carousel.js`. Expected:
  - `carousel-out/slide1.jpg`..`slideN.jpg`, with N between 7 and 10, and `caption.txt`;
  - the log shows at most 6 Gemini calls.

  Open the slides: every photo matches its line, no seller text shows, and the cover shows no product. If `.env` is missing, say so in the report; the controller runs it in Actions (Task 8).
- [ ] **Step 6: Commit.** `git add scripts/daily-carousel.js carousel/job.js carousel/rules.js .github/workflows/daily-carousel.yml test/carousel-job.test.js test/carousel-rules.test.js && git commit -m "feat(carousel): the daily job builds the list carousel from themes"`

---

### Task 8: Release check (controller; no code)

- [ ] Confirm PR #31 is merged into `main`, and rebase or merge `main` into this branch.
- [ ] Apply `supabase/carousel-list.sql` to production with the Supabase MCP `execute_sql`. Check that `products` and `theme` exist in `carousel_drafts`.
- [ ] Ask the owner to add `DEALS_BOT_TOKEN` to Render, then deploy the branch only when he says so.
- [ ] Push the branch. Run `daily-carousel.yml` with `--ref list-carousel-design -f dry=true` and download the artifact. Compare the slides with `docs/list-carousel-example/`.
- [ ] Run it once without `dry`. The owner gets the album, the caption, the links and the buttons in `@panda_reels_approve_bot`. He presses publish only if he wants it live.
- [ ] Merge only after the owner writes "תמזג".
- [ ] Later step, outside this plan: the full list of 100+ themes and the cover images per theme, both for owner approval.
