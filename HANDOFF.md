# HANDOFF – panda-ali-bot (15.12.2026)

## Goal
Replace the daily Instagram reel with a daily **list carousel**: "7 דברים שאתם חייבים לאוטו שלכם" (5-8 products, one per slide),
approved by Maor in Telegram, then posted to Instagram + Facebook + a links post in @panda_deals_il.

## Current state
- **Live on main (PR #30):** the single-product "uses" carousel (being replaced). Runs 05:40 Israel (GitHub cron `40 3 * * *` +
  cron-job.org). Reels schedule removed. Supabase (AURA project `oglhuhnppdlekviodkjb`): table `carousel_drafts` + public bucket `carousels` exist.
- **PR #31 `fix/gemini-long-wait` – NOT merged:** a Gemini 429 asking to wait > 120 s (daily quota) fails at once, so `geminiAny`
  moves on and the owner gets "Gemini לא ענה" instead of a 40-min silent hang. Needed before tomorrow 05:40 and by the new plan.
- **Branch `list-carousel-design` (pushed, no PR):** approved spec `docs/superpowers/specs/2026-12-15-list-carousel-design.md`,
  example `docs/list-carousel-example/slide1-9.jpg`, plan `docs/superpowers/plans/2026-12-15-list-carousel.md` (8 tasks, not built).
- A real single-product carousel (car under-seat drawer, draft 1) waits in @panda_reels_approve_bot; Maor hasn't pressed.

## Next steps
1. Maor: "תמזג" for PR #31.
2. Build the plan with /subagent-driven-development (Maor asked for agents + reviewer), on a branch from `list-carousel-design`.
3. Before go-live: Maor approves the 10 starter themes (in the plan) and later the 100+ list; apply `supabase/carousel-list.sql`
   (free hand on AURA Supabase, via the browser SQL editor – the Supabase connector points at another account).

## Decisions and why
- Lists, not one product: one-product carousel looked boring (Maor). Cover: no product hints, theme emoji/photo, no subtitle.
- Product slide: big photo + number + name + one line. No price, no "X כבר קנו", no tags, no counters (Maor).
- Photo must match the line and have no seller English text; if no clean photo, drop the product.
- Links: "כל הקישורים בביו" -> bio = Telegram group, bot posts numbered links there on publish. Comment-to-DM later.
- Gemini free only. OpenAI tested 15.12 (4¢): its checker rejected good text twice; not adopted.
- Links post uses the server's existing `BOT_TOKEN` (deals bot, already admin in the group).

## Files touched today
reel-style3.js + test/reel-style3.test.js (PR #31); carousel/*, scripts/daily-carousel.js, meta.js, reels.js, index.js,
.github/workflows/daily-carousel.yml, daily-reel.yml, supabase/carousel.sql (PR #30); docs/* on list-carousel-design.

## Run / verify
- Tests: `npm test` (expect 4 known failures that also fail on main).
- Real run: `gh workflow run daily-carousel.yml --ref <branch> -f auto=false -f dry=false`, then `gh run view <id> --log`.
- Never `npm start`. Never paste secrets. Merge only on "תמזג".

## Known traps
- Gemini free daily quota resets ~10:00 Israel; 05:40 runs may get "Gemini לא ענה" on heavy days.
- Local .env lacks Supabase keys and DEALS_OWNER_ID (has ADMIN_USER_ID); real runs go through GitHub.
- cron-job.org: Maor must disable the 3 reel jobs (04:40/06:40/08:40) and add a 05:40 carousel job himself.
- Instagram swipe direction in Hebrew still unchecked on a phone.
