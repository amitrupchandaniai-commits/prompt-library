-- Prompt tests (test cases, runs, results) and framework templates on prompts.
--
-- Apply this BEFORE deploying the code that uses it: the library list and the
-- prompt page select the new columns/tables.

------------------------------------------------------------------------------
-- 1. Framework templates
------------------------------------------------------------------------------
alter table public.prompts
  add column framework text
    check (framework in ('co-star', 'risen', 'rtf', 'crispe')),
  add column framework_parts jsonb not null default '{}'
    check (jsonb_typeof(framework_parts) = 'object');

create index prompts_user_framework_idx on public.prompts (user_id, framework)
  where framework is not null;

------------------------------------------------------------------------------
-- 2. is_demo_user() helper
------------------------------------------------------------------------------
-- The demo flag lives in auth.users.raw_app_meta_data (service-role only, see
-- 0020), which signed-in users can't read directly, hence security definer.
-- Reads the table rather than the JWT so a token issued before the account was
-- flagged can't slip through.
create or replace function public.is_demo_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select u.raw_app_meta_data ->> 'is_demo' = 'true'
      from auth.users u
      where u.id = (select auth.uid())
    ),
    false
  );
$$;

revoke execute on function public.is_demo_user() from public, anon;
grant execute on function public.is_demo_user() to authenticated;

------------------------------------------------------------------------------
-- 3. Tables
------------------------------------------------------------------------------
create table public.prompt_test_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  prompt_id uuid not null references public.prompts (id) on delete cascade,
  name text not null,
  -- One value per {{VARIABLE}} in the prompt, plus optional free text that is
  -- appended after the prompt (for prompts without variables).
  input_values jsonb not null default '{}' check (jsonb_typeof(input_values) = 'object'),
  input_text text,
  expected_points text[] not null default '{}',
  banned_content text[] not null default '{}',
  format_rules text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index prompt_test_cases_prompt_id_idx on public.prompt_test_cases (prompt_id, created_at);
create index prompt_test_cases_user_id_idx on public.prompt_test_cases (user_id);

create trigger prompt_test_cases_set_updated_at
  before update on public.prompt_test_cases
  for each row execute function public.set_updated_at();

create table public.prompt_test_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  prompt_id uuid not null references public.prompts (id) on delete cascade,
  prompt_version_id uuid not null references public.prompt_versions (id) on delete cascade,
  version_number int not null,
  provider text not null,
  model text not null,
  grader_model text not null,
  created_at timestamptz not null default now()
);

create index prompt_test_runs_prompt_created_idx on public.prompt_test_runs (prompt_id, created_at desc);
create index prompt_test_runs_user_id_idx on public.prompt_test_runs (user_id);
create index prompt_test_runs_version_id_idx on public.prompt_test_runs (prompt_version_id);

create table public.prompt_test_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.prompt_test_runs (id) on delete cascade,
  -- Deleting a test case keeps its past scores; case_snapshot still says what was tested.
  test_case_id uuid references public.prompt_test_cases (id) on delete set null,
  case_snapshot jsonb not null,
  output text,
  -- Null when the case couldn't be scored (see error).
  score smallint check (score between 0 and 10),
  reason text,
  error text,
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  latency_ms int not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index prompt_test_results_run_id_idx on public.prompt_test_results (run_id);
create index prompt_test_results_test_case_id_idx on public.prompt_test_results (test_case_id);

------------------------------------------------------------------------------
-- 4. Row-level security: own rows only, and no writes from the demo account
------------------------------------------------------------------------------
alter table public.prompt_test_cases enable row level security;
alter table public.prompt_test_runs enable row level security;
alter table public.prompt_test_results enable row level security;

create policy "prompt_test_cases_select_own" on public.prompt_test_cases
  for select using ((select auth.uid()) = user_id);

create policy "prompt_test_cases_insert_own" on public.prompt_test_cases
  for insert with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (select 1 from public.prompts p where p.id = prompt_id and p.user_id = (select auth.uid()))
  );

create policy "prompt_test_cases_update_own" on public.prompt_test_cases
  for update
  using ((select auth.uid()) = user_id and not (select public.is_demo_user()))
  with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (select 1 from public.prompts p where p.id = prompt_id and p.user_id = (select auth.uid()))
  );

create policy "prompt_test_cases_delete_own" on public.prompt_test_cases
  for delete using ((select auth.uid()) = user_id and not (select public.is_demo_user()));

-- Runs and results are append-only history: no update/delete policies, and the
-- privileges are revoked below. Deleting the prompt still cascades.
create policy "prompt_test_runs_select_own" on public.prompt_test_runs
  for select using ((select auth.uid()) = user_id);

create policy "prompt_test_runs_insert_own" on public.prompt_test_runs
  for insert with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (
      select 1
      from public.prompt_versions v
      join public.prompts p on p.id = v.prompt_id
      where v.id = prompt_test_runs.prompt_version_id
        and v.version_number = prompt_test_runs.version_number
        and p.id = prompt_test_runs.prompt_id
        and p.user_id = (select auth.uid())
    )
  );

create policy "prompt_test_results_select_own" on public.prompt_test_results
  for select using (
    exists (select 1 from public.prompt_test_runs r where r.id = run_id and r.user_id = (select auth.uid()))
  );

create policy "prompt_test_results_insert_own" on public.prompt_test_results
  for insert with check (
    not (select public.is_demo_user())
    and exists (
      select 1
      from public.prompt_test_runs r
      where r.id = prompt_test_results.run_id
        and r.user_id = (select auth.uid())
        and (
          prompt_test_results.test_case_id is null
          or exists (
            select 1 from public.prompt_test_cases c
            where c.id = prompt_test_results.test_case_id and c.prompt_id = r.prompt_id
          )
        )
    )
  );

grant select, insert, update, delete on public.prompt_test_cases to authenticated;
grant select, insert on public.prompt_test_runs, public.prompt_test_results to authenticated;
revoke update, delete, truncate on public.prompt_test_runs, public.prompt_test_results from anon, authenticated;
revoke insert, update, delete, truncate on public.prompt_test_cases from anon;
revoke insert on public.prompt_test_runs, public.prompt_test_results from anon;
