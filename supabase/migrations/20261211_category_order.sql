-- Shopping list: the household's own category order (store walking order), synced live
alter table public.households add column if not exists cat_order text[];
alter publication supabase_realtime add table public.households;
