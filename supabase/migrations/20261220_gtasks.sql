-- Shopping list: link a Google Tasks list, so "Hey Google, add milk to my shopping list" lands in our list.
-- Tokens live only here and are read only by the gtasks edge function (no access for app users).
create table if not exists public.gtasks_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  list_id uuid references public.lists(id) on delete set null, -- our list; null = the household's default
  tasklist_id text,
  tasklist_title text,
  refresh_token text,
  access_token text,
  access_expires timestamptz,
  state text,
  return_to text,
  sync_at timestamptz,
  last_ok timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create table if not exists public.gtasks_map (
  user_id uuid not null references public.gtasks_links(user_id) on delete cascade,
  task_id text not null,
  entry_id uuid not null,
  task_updated text,
  done boolean not null default false,
  primary key (user_id, task_id)
);
alter table public.gtasks_links enable row level security;
alter table public.gtasks_map enable row level security;
revoke all on public.gtasks_links, public.gtasks_map from anon, authenticated;

-- rows changed by the sync (no signed-in user) keep the person who said them, so toasts read "Roy added milk"
create or replace function public.entries_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  select l.household_id into new.household_id from public.lists l where l.id = new.list_id;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
