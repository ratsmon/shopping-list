# רשימת קניות · Shopping List

A playful, real-time, shared shopping list. Hebrew first (RTL), with an English toggle.

- **Stack:** plain HTML/CSS/JS modules (no build step), Supabase for sign-in, Postgres with row-level security, and realtime.
- **Hosting:** GitHub Pages from `main` (root). Installable to the phone home screen (PWA).
- **Backend:** Supabase project `shopping-list` (`ydtehhvuofezshizhtip`, eu-central-1). Schema lives in `supabase/migrations/`.

## Features
Households with invite links · several lists with a default (⭐) · paste a whole list (newlines, commas, bullets, numbering, quantities like `2 חלב` / `חלב x2`) · dedupe incl. singular/plural and typos · automatic categories and emoji (editable, remembered per household) · labels on known items + filter pills · statuses: needed / pending (🚚 ordered) / done · live ticking with "Dana ticked milk ✓" toasts · clear the cart with undo · export as text (copy/share).

## Offline
The installed app opens instantly from the service worker cache and shows the last synced lists (saved on the device), then syncs in the background. Edits made offline (ticking, adding, editing, removing) wait in an on-device queue (📡 with a count in the header) and are sent when the connection is back. Replays merge with what others changed meanwhile: the same product added twice becomes one item and one entry, a field someone else changed after your edit keeps their value, labels are merged, and an offline delete skips rows someone touched afterwards.

When deploying, bump `V` in `sw.js` (and the `?v=` in `index.html`) so open apps pick up the new version.

## Local dev
`python3 -m http.server` in this folder, then open http://localhost:8000.
Sign-in links redirect to the URL configured in Supabase Auth → URL configuration.
