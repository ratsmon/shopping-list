# רשימת קניות · Shopping List

A playful, real-time, shared shopping list. Hebrew first (RTL), with an English toggle.

- **Stack:** plain HTML/CSS/JS modules (no build step), Supabase for sign-in, Postgres with row-level security, and realtime.
- **Hosting:** GitHub Pages from `main` (root). Installable to the phone home screen (PWA).
- **Backend:** Supabase project `shopping-list` (`ydtehhvuofezshizhtip`, eu-central-1). Schema lives in `supabase/migrations/`.

## Features
Households with invite links · several lists with a default (⭐) · paste a whole list (newlines, commas, bullets, numbering, quantities like `2 חלב` / `חלב x2`) · add from a picture of a list, a recipe or products · dedupe incl. singular/plural and typos (names spelling can't link are listed in `same.js`; `tools/check-catalog.mjs` finds candidates and items without their own picture) · automatic categories (editable, remembered per household) and a separate picture per product (`itemicons.js`: an emoji where one fits, drawn otherwise; `noto.js` holds parts from Google's Noto Emoji, Apache 2.0) · labels on known items + filter pills · item prices, and a label's total (long-press the label) · statuses: needed / pending (🚚 ordered) / done · live ticking with "Dana ticked milk ✓" toasts · undo (Ctrl+Z / Cmd+Z on a computer, Ctrl+Y or Ctrl+Shift+Z to redo) · export as text (copy/share).

## Add by voice (Google Tasks)
Menu → Add by voice links Google Tasks. Default: a note task (e.g. "Grocery list") in the main list, one item per line, since Google Assistant only writes to the main list; a separate Tasks list also works. It links a Google Tasks list, so "Hey Google, add milk to my shopping list" lands in the shared list (dedupe and categories as usual). It's a two-way mirror: ticking in either place ticks the other, removing removes. The edge function `supabase/functions/gtasks` does the work; there's no background job, the app asks it to sync while anyone in the household has the app open (on open, every minute while visible, and shortly after a change). Setup: Google Tasks API enabled on the OAuth client's Google Cloud project, redirect URI `https://ydtehhvuofezshizhtip.supabase.co/functions/v1/gtasks/callback`, and the function secrets `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. Deploy with JWT verification off (it checks tokens itself). The function carries a copy of `categories.js` (the test checks it matches). Tests: `deno run -A supabase/tests/gtasks_test.ts`.

## Add from a picture
The camera button next to the add line (or pasting an image into it) shrinks the picture on the device and sends it to the edge function `supabase/functions/read-picture`, which asks Google Gemini for the items. They open in the paste preview, where names can be corrected before anything is added. We don't store the picture. Setup: the function secret `GEMINI_API_KEY` (from https://aistudio.google.com/apikey). Deploy with JWT verification off (it checks tokens itself). Tests: `deno run -A supabase/tests/read_picture_test.ts`.

## Offline
The installed app opens instantly from the service worker cache and shows the last synced lists (saved on the device), then syncs in the background. Edits made offline (ticking, adding, editing, removing) wait in an on-device queue (📡 with a count in the header) and are sent when the connection is back. Replays merge with what others changed meanwhile: the same product added twice becomes one item and one entry, a field someone else changed after your edit keeps their value, labels are merged, and an offline delete skips rows someone touched afterwards.

When deploying, bump `V` in `sw.js` (and the `?v=` in `index.html`) so open apps pick up the new version.

## Local dev
`python3 -m http.server` in this folder, then open http://localhost:8000.
Sign-in links redirect to the URL configured in Supabase Auth → URL configuration.
