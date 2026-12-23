-- Shopping list: the price of one unit of an item, and where a looked-up price came from
-- (price_info = { store, size, url, at }; null for a price typed in the app)
alter table public.items
  add column if not exists price numeric(10,2) check (price >= 0),
  add column if not exists price_info jsonb;
