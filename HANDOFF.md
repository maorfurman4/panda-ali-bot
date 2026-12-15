# HANDOFF – panda-ali-bot (15.12.2026)

## Goal
Instagram content for Panda deals = hand-made "list carousels" ("7 דברים שאתם חייבים ל..."), made in a Claude session,
sent to Maor in @panda_reels_approve_bot with ✅ לפרסם / ⏭ לדלג. He decides what to post and when (about one a day).

## Current state
- Branch `manual-carousels` (pushed, NOT merged, does not need merging to work):
  - `carousel/list/make.py` + panda PNGs: renders a list carousel from `<dir>/spec.json` + `<dir>/use/<img>.jpg`.
  - `scripts/send-carousel.js`: uploads slides to Supabase bucket `carousels`, saves a `carousel_drafts` row, sends album +
    caption with cpub#/cskip# buttons (handled by the live Render server, `reels.js onCarousel`) + channel post with affiliate links.
  - `.github/workflows/send-carousel.yml`: on push of `carousels/queue.txt` to this branch, sends each "<dir>|<label>" line.
    Runs on GitHub because the Supabase/Meta keys are only in GitHub secrets (local .env lacks them; Maor fills .env himself).
  - `carousels/2026-12-16-*`: the first 7 lists (winter, car, kitchen, cleaning, bathroom, desk, travel) = drafts 2-8, sent.
- GitHub workflows: Daily reel + Daily carousel DISABLED (manually). Daily deals (hourly, group) and Daily check stay ON.
- PR #31 (`fix/gemini-long-wait`) not merged; no longer urgent (the auto jobs are off).
- Branch `list-carousel-design`: spec + plan for an automatic list carousel. Shelved: AI could not crop seller text reliably.

## Next steps
1. Watch Maor's first "לפרסם" press: first real carousel publish to Instagram through the bot (not tested before).
2. When he asks for more: build new themes the same way, append lines to a FRESH `carousels/queue.txt`, push.

## How to make a carousel (what worked)
- One subagent per theme: free AliExpress search (`searchProducts`, >=1000 sold, >=95%), look at photos, crop out ALL seller
  text by eye, drop products with no clean photo, write spec.json in the car format (`carousels/2026-12-16-car/spec.json`).
- Render: `python3 carousel/list/make.py <dir>`; review a strip of all slides; fix Hebrew lines yourself.
- Copy `<dir>/spec.json` + `<dir>/out/slide*.jpg` into `carousels/<date>-<theme>/`, write queue.txt, commit, push, then
  `gh run watch` the "Send carousels" run. Afterwards empty queue.txt and push (so nothing is resent).

## Decisions and why
- Hebrew rules: plural, name <=5 words, one line 6-12 words matching the photo, no price, no "X כבר קנו", no tags.
- Cover: black, big yellow number, theme emoji, no product hints. Close: "כל הקישורים למוצרים נמצאים בביו".
- No paid AI without Maor's OK. OpenAI tests today cost ~7.5¢ total; Gemini free quota resets ~10:00 Israel.

## Known traps
- Never `npm start`. Never paste or read secrets. Merge to main only on "תמזג".
- cron-job.org may still call the reel/carousel workflows; they are disabled so nothing runs. Maor may delete those jobs.
- Instagram swipe direction in Hebrew still unchecked on a phone.
