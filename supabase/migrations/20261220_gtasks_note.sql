-- Google Assistant only writes to the main Tasks list: sync with one task's free-text notes ("Grocery list") there.
alter table public.gtasks_links add column if not exists note_task_id text;
