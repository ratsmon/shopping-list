-- Shopping list: labels belong to an item on a given list (entries), not to the item everywhere.
-- Existing labels are copied onto every list the item is on, so nothing changes until you edit them.
-- items.labels is left in place (unused by the app from now on) so older cached app versions keep working.
alter table public.entries add column if not exists labels text[] not null default '{}';

begin;
alter table public.entries disable trigger entries_stamp; -- keep "last changed" times as they are
update public.entries e set labels = i.labels
from public.items i
where i.id = e.item_id and coalesce(array_length(i.labels, 1), 0) > 0 and e.labels = '{}';
alter table public.entries enable trigger entries_stamp;
commit;
