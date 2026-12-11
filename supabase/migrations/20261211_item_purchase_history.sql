-- Shopping list: remember how often and when each item was bought, and by whom
alter table public.items
  add column if not exists buy_count integer not null default 0,
  add column if not exists last_bought_at timestamptz,
  add column if not exists last_bought_by uuid;

create or replace function public.entries_bought() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    update public.items set buy_count = buy_count + 1, last_bought_at = now(), last_bought_by = new.updated_by where id = new.item_id;
  elsif old.status = 'done' and new.status <> 'done' then
    update public.items set buy_count = greatest(buy_count - 1, 0) where id = new.item_id;
  end if;
  return null;
end $$;

drop trigger if exists entries_bought on public.entries;
create trigger entries_bought after update of status on public.entries
  for each row execute function public.entries_bought();

update public.items i set buy_count = d.n, last_bought_at = d.at, last_bought_by = d.by
from (select distinct on (item_id) item_id, count(*) over (partition by item_id) as n, updated_at as at, updated_by as by
      from public.entries where status = 'done' order by item_id, updated_at desc) d
where d.item_id = i.id;
