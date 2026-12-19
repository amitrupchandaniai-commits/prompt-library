-- Write in my style: each user's own writing samples and the short style
-- profile made from them. Nothing else about the user is stored here.
--
-- Apply this BEFORE deploying the code that uses it. It only adds one new
-- table and one helper function: nothing existing is changed.

------------------------------------------------------------------------------
-- 1. Table: one row per user
------------------------------------------------------------------------------
-- A check constraint can't look inside an array with a subquery, so the
-- "1 to 3 samples, each 1 to 1,500 characters" rule lives in this function.
create function public.writing_samples_ok(samples text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_length(samples, 1), 0) between 1 and 3
    and array_ndims(samples) = 1
    and not exists (
      select 1 from unnest(samples) as s
      where s is null or char_length(s) < 1 or char_length(s) > 1500
    );
$$;

create table public.writing_styles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  samples text[] not null check (public.writing_samples_ok(samples)),
  profile text not null check (char_length(profile) between 1 and 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger writing_styles_set_updated_at
  before update on public.writing_styles
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- 2. Row-level security: own row only, and no writes from the demo account
------------------------------------------------------------------------------
alter table public.writing_styles enable row level security;

create policy "writing_styles_select_own" on public.writing_styles
  for select using ((select auth.uid()) = user_id);
create policy "writing_styles_insert_own" on public.writing_styles
  for insert with check ((select auth.uid()) = user_id and not (select public.is_demo_user()));
create policy "writing_styles_update_own" on public.writing_styles
  for update
  using ((select auth.uid()) = user_id and not (select public.is_demo_user()))
  with check ((select auth.uid()) = user_id and not (select public.is_demo_user()));
create policy "writing_styles_delete_own" on public.writing_styles
  for delete using ((select auth.uid()) = user_id and not (select public.is_demo_user()));

revoke all on public.writing_styles from anon, authenticated;
grant select, insert, update, delete on public.writing_styles to authenticated;
