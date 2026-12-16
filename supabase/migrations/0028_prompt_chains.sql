-- Prompt chains: library prompts linked so each step's answer feeds the next,
-- tested as one with the same append-only score history as prompt tests (0021).
--
-- Apply this BEFORE deploying the code that uses it. It only adds new tables
-- and functions: nothing existing is changed.

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------
create table public.prompt_chains (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index prompt_chains_user_idx on public.prompt_chains (user_id, updated_at desc);

create trigger prompt_chains_set_updated_at
  before update on public.prompt_chains
  for each row execute function public.set_updated_at();

create table public.prompt_chain_steps (
  id uuid primary key default gen_random_uuid(),
  chain_id uuid not null references public.prompt_chains (id) on delete cascade,
  position int not null check (position between 1 and 5),
  -- Deleting a prompt leaves a gap to fill. Closing the gap silently would
  -- feed one step's answer to a prompt that wasn't written for it.
  prompt_id uuid references public.prompts (id) on delete set null,
  -- The {{VARIABLE}} the previous answer goes into. Null: it's added after the prompt.
  input_variable text check (input_variable ~ '^[A-Z0-9_]{1,100}$'),
  unique (chain_id, position),
  check (position > 1 or input_variable is null)
);

create index prompt_chain_steps_prompt_idx on public.prompt_chain_steps (prompt_id);

create table public.prompt_chain_test_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  chain_id uuid not null references public.prompt_chains (id) on delete cascade,
  name text not null,
  -- One value per variable the chain asks for, plus optional text added after the first prompt.
  input_values jsonb not null default '{}' check (jsonb_typeof(input_values) = 'object'),
  input_text text,
  expected_points text[] not null default '{}',
  banned_content text[] not null default '{}',
  format_rules text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index prompt_chain_test_cases_chain_idx on public.prompt_chain_test_cases (chain_id, created_at);
create index prompt_chain_test_cases_user_idx on public.prompt_chain_test_cases (user_id);

create trigger prompt_chain_test_cases_set_updated_at
  before update on public.prompt_chain_test_cases
  for each row execute function public.set_updated_at();

create table public.prompt_chain_test_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  chain_id uuid not null references public.prompt_chains (id) on delete cascade,
  -- Exactly what was tested: the prompt version and link of every step, in order.
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  -- Set by the trigger below, never by the caller.
  version_number int not null default 0,
  provider text not null,
  model text not null,
  grader_model text not null,
  created_at timestamptz not null default now()
);

create index prompt_chain_test_runs_chain_idx on public.prompt_chain_test_runs (chain_id, created_at desc);
create index prompt_chain_test_runs_user_idx on public.prompt_chain_test_runs (user_id);

create table public.prompt_chain_test_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.prompt_chain_test_runs (id) on delete cascade,
  test_case_id uuid references public.prompt_chain_test_cases (id) on delete set null,
  case_snapshot jsonb not null,
  -- [{ "title": ..., "output": ... }] for every step that answered.
  step_outputs jsonb not null default '[]' check (jsonb_typeof(step_outputs) = 'array'),
  -- Null when the case couldn't be scored (see error).
  score smallint check (score between 0 and 10),
  reason text,
  error text,
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  latency_ms int not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index prompt_chain_test_results_run_idx on public.prompt_chain_test_results (run_id);
create index prompt_chain_test_results_case_idx on public.prompt_chain_test_results (test_case_id);

------------------------------------------------------------------------------
-- 2. Chain versions
------------------------------------------------------------------------------
-- A chain changes when its links change or when the text of any prompt in it
-- does. The first run after a change gets the next version number.
create or replace function public.number_chain_test_run()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  latest record;
begin
  -- One run at a time per chain, so two can't take the same number.
  perform 1 from public.prompt_chains c where c.id = new.chain_id for update;
  select r.version_number, r.steps into latest
  from public.prompt_chain_test_runs r
  where r.chain_id = new.chain_id
  order by r.version_number desc
  limit 1;
  new.version_number := case
    when latest.version_number is null then 1
    when latest.steps = new.steps then latest.version_number
    else latest.version_number + 1
  end;
  return new;
end;
$$;

revoke execute on function public.number_chain_test_run() from public, anon, authenticated;

create trigger prompt_chain_test_runs_number
  before insert on public.prompt_chain_test_runs
  for each row execute function public.number_chain_test_run();

------------------------------------------------------------------------------
-- 3. Row-level security: own rows only, and no writes from the demo account
------------------------------------------------------------------------------
alter table public.prompt_chains enable row level security;
alter table public.prompt_chain_steps enable row level security;
alter table public.prompt_chain_test_cases enable row level security;
alter table public.prompt_chain_test_runs enable row level security;
alter table public.prompt_chain_test_results enable row level security;

create policy "prompt_chains_select_own" on public.prompt_chains
  for select using ((select auth.uid()) = user_id);
create policy "prompt_chains_insert_own" on public.prompt_chains
  for insert with check ((select auth.uid()) = user_id and not (select public.is_demo_user()));
create policy "prompt_chains_update_own" on public.prompt_chains
  for update
  using ((select auth.uid()) = user_id and not (select public.is_demo_user()))
  with check ((select auth.uid()) = user_id and not (select public.is_demo_user()));
create policy "prompt_chains_delete_own" on public.prompt_chains
  for delete using ((select auth.uid()) = user_id and not (select public.is_demo_user()));

create policy "prompt_chain_steps_select_own" on public.prompt_chain_steps
  for select using (
    exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
  );
create policy "prompt_chain_steps_insert_own" on public.prompt_chain_steps
  for insert with check (
    not (select public.is_demo_user())
    and exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
    and exists (select 1 from public.prompts p where p.id = prompt_id and p.user_id = (select auth.uid()))
  );
create policy "prompt_chain_steps_delete_own" on public.prompt_chain_steps
  for delete using (
    not (select public.is_demo_user())
    and exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
  );

create policy "prompt_chain_test_cases_select_own" on public.prompt_chain_test_cases
  for select using ((select auth.uid()) = user_id);
create policy "prompt_chain_test_cases_insert_own" on public.prompt_chain_test_cases
  for insert with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
  );
create policy "prompt_chain_test_cases_update_own" on public.prompt_chain_test_cases
  for update
  using ((select auth.uid()) = user_id and not (select public.is_demo_user()))
  with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
  );
create policy "prompt_chain_test_cases_delete_own" on public.prompt_chain_test_cases
  for delete using ((select auth.uid()) = user_id and not (select public.is_demo_user()));

-- Runs and results are append-only history, as in 0021. Deleting the chain deletes them.
create policy "prompt_chain_test_runs_select_own" on public.prompt_chain_test_runs
  for select using ((select auth.uid()) = user_id);
create policy "prompt_chain_test_runs_insert_own" on public.prompt_chain_test_runs
  for insert with check (
    (select auth.uid()) = user_id
    and not (select public.is_demo_user())
    and exists (select 1 from public.prompt_chains c where c.id = chain_id and c.user_id = (select auth.uid()))
  );

create policy "prompt_chain_test_results_select_own" on public.prompt_chain_test_results
  for select using (
    exists (select 1 from public.prompt_chain_test_runs r where r.id = run_id and r.user_id = (select auth.uid()))
  );
create policy "prompt_chain_test_results_insert_own" on public.prompt_chain_test_results
  for insert with check (
    not (select public.is_demo_user())
    and exists (
      select 1
      from public.prompt_chain_test_runs r
      where r.id = prompt_chain_test_results.run_id
        and r.user_id = (select auth.uid())
        and (
          prompt_chain_test_results.test_case_id is null
          or exists (
            select 1 from public.prompt_chain_test_cases c
            where c.id = prompt_chain_test_results.test_case_id and c.chain_id = r.chain_id
          )
        )
    )
  );

revoke all on public.prompt_chains, public.prompt_chain_steps, public.prompt_chain_test_cases,
  public.prompt_chain_test_runs, public.prompt_chain_test_results from anon, authenticated;
grant select, insert, update, delete on public.prompt_chains, public.prompt_chain_test_cases to authenticated;
grant select, insert, delete on public.prompt_chain_steps to authenticated;
grant select, insert on public.prompt_chain_test_runs, public.prompt_chain_test_results to authenticated;

------------------------------------------------------------------------------
-- 4. Saving a chain and its steps together
------------------------------------------------------------------------------
-- Runs as the caller, so every policy above applies. p_steps is
-- [{ "prompt_id": uuid, "input_variable": text or null }] in order.
create or replace function public.save_prompt_chain(
  p_chain_id uuid,
  p_name text,
  p_description text,
  p_steps jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) not between 2 and 5 then
    raise exception 'A chain needs 2 to 5 steps';
  end if;

  if p_chain_id is null then
    insert into public.prompt_chains (user_id, name, description)
    values ((select auth.uid()), p_name, p_description)
    returning id into v_id;
  else
    update public.prompt_chains
    set name = p_name, description = p_description
    where id = p_chain_id and user_id = (select auth.uid())
    returning id into v_id;
    if v_id is null then
      raise exception 'Chain not found';
    end if;
    delete from public.prompt_chain_steps where chain_id = v_id;
  end if;

  insert into public.prompt_chain_steps (chain_id, position, prompt_id, input_variable)
  select v_id, s.ordinality, (s.value ->> 'prompt_id')::uuid, s.value ->> 'input_variable'
  from jsonb_array_elements(p_steps) with ordinality as s (value, ordinality);

  return v_id;
end;
$$;

revoke execute on function public.save_prompt_chain(uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_prompt_chain(uuid, text, text, jsonb) to authenticated;
