# רשימת קניות · Shopping List

A playful, real-time, shared shopping list. Hebrew first (RTL), with an English toggle.

- **Stack:** plain HTML/CSS/JS modules (no build step), Supabase for sign-in, Postgres with row-level security, and realtime.
- **Hosting:** GitHub Pages from `main` (root). Installable to the phone home screen (PWA).
- **Backend:** Supabase project `shopping-list` (`ydtehhvuofezshizhtip`, eu-central-1). Schema lives in `supabase/migrations/`.

## Features
Households with invite links · several lists with a default (⭐) · paste a whole list (newlines, commas, bullets, numbering, quantities like `2 חלב` / `חלב x2`) · dedupe incl. singular/plural and typos · automatic categories and emoji (editable, remembered per household) · labels on known items + filter pills · statuses: needed / pending (🚚 ordered) / done · live ticking with "Dana ticked milk ✓" toasts · clear the cart with undo · export as text (copy/share).

## Local dev
`python3 -m http.server` in this folder, then open http://localhost:8000.
Sign-in links redirect to the URL configured in Supabase Auth → URL configuration.
