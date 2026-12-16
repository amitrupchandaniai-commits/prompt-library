-- Prompting techniques that Prompt Scout finds, kept in their own list, and the
-- last fetch error on each source.
--
-- Adds one table and one nullable column. No existing value changes.

create table public.scout_techniques (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- The name in lowercase letters and digits only, so "Few-Shot" and
  -- "few shot" are one technique. Set by the app (lib/scout/techniques.ts).
  name_key text not null unique,
  description text not null,
  example text not null,
  -- How many articles described it. Seeing it again adds one; the first
  -- description and example stay.
  times_seen int not null default 1,
  run_id uuid references public.research_runs (id) on delete set null,
  source_id uuid references public.sources (id) on delete set null,
  source_name text,
  source_url text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index scout_techniques_last_seen_at_idx on public.scout_techniques (last_seen_at desc);
create index scout_techniques_run_id_idx on public.scout_techniques (run_id);
create index scout_techniques_source_id_idx on public.scout_techniques (source_id);

-- Admin only, like the rest of Prompt Scout (0020). The demo account is never
-- an admin; it's refused by name as well.
alter table public.scout_techniques enable row level security;
revoke all on public.scout_techniques from anon, authenticated;
grant select, insert, update, delete on public.scout_techniques to authenticated;
grant all on public.scout_techniques to service_role;

create policy "scout_techniques_all_admin" on public.scout_techniques
  for all to authenticated
  using ((select public.is_admin()) and not (select public.is_demo_user()))
  with check ((select public.is_admin()) and not (select public.is_demo_user()));

-- Null when the last scan worked.
alter table public.sources add column last_error text;
