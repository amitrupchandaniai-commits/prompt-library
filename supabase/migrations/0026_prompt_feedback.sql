-- Real uses (copied, run, or sent to another tool) and thumbs up/down, for
-- users' own prompts and pack prompts.
--
-- Adds two tables, two triggers and six functions. No existing value changes.

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------
create table public.prompt_uses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  prompt_id uuid references public.prompts (id) on delete cascade,
  pack_prompt_id uuid references public.pack_prompts (id) on delete cascade,
  action text not null check (action in ('copy', 'run', 'mcp', 'extension')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(prompt_id, pack_prompt_id) = 1)
);

create index prompt_uses_user_id_idx on public.prompt_uses (user_id, created_at desc);
create index prompt_uses_prompt_id_idx on public.prompt_uses (prompt_id);
create index prompt_uses_pack_prompt_id_idx on public.prompt_uses (pack_prompt_id);

create table public.prompt_votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  prompt_id uuid references public.prompts (id) on delete cascade,
  pack_prompt_id uuid references public.pack_prompts (id) on delete cascade,
  is_up boolean not null,
  -- False once the prompt's text has changed: the vote was about the old text.
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  check (num_nonnulls(prompt_id, pack_prompt_id) = 1)
);

create index prompt_votes_user_id_idx on public.prompt_votes (user_id);
create index prompt_votes_prompt_id_idx on public.prompt_votes (prompt_id);
create index prompt_votes_pack_prompt_id_idx on public.prompt_votes (pack_prompt_id);

-- Pack prompts are shared, so one person gets one vote. Your own prompt only
-- has you, so there each vote rates one use and they add up.
create unique index prompt_votes_one_per_pack_prompt_idx on public.prompt_votes (user_id, pack_prompt_id)
  where is_current and pack_prompt_id is not null;

------------------------------------------------------------------------------
-- 2. Row-level security: users see their own rows; only the server writes
------------------------------------------------------------------------------
alter table public.prompt_uses enable row level security;
alter table public.prompt_votes enable row level security;
revoke all on public.prompt_uses, public.prompt_votes from anon, authenticated;
grant select on public.prompt_uses, public.prompt_votes to authenticated;
grant all on public.prompt_uses, public.prompt_votes to service_role;

create policy "prompt_uses_select_own" on public.prompt_uses
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "prompt_votes_select_own" on public.prompt_votes
  for select to authenticated using ((select auth.uid()) = user_id);

------------------------------------------------------------------------------
-- 3. A new text starts with no votes
------------------------------------------------------------------------------
-- Security definer because users can't write to prompt_votes themselves.
create or replace function public.retire_prompt_votes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'prompts' then
    update public.prompt_votes set is_current = false where prompt_id = new.id and is_current;
  else
    update public.prompt_votes set is_current = false where pack_prompt_id = new.id and is_current;
  end if;
  return null;
end;
$$;

create trigger prompts_retire_votes
  after update on public.prompts
  for each row when (old.prompt_text is distinct from new.prompt_text)
  execute function public.retire_prompt_votes();

create trigger pack_prompts_retire_votes
  after update on public.pack_prompts
  for each row when (old.prompt_text is distinct from new.prompt_text)
  execute function public.retire_prompt_votes();

------------------------------------------------------------------------------
-- 4. Recording, for the server only
------------------------------------------------------------------------------
-- p_kind is 'prompt' (one of the user's own) or 'pack' (one they can read).
-- The demo account is shared with strangers, so nothing it does counts.
create or replace function public.user_can_rate_prompt(p_user_id uuid, p_kind text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
      select 1 from auth.users u where u.id = p_user_id and u.raw_app_meta_data ->> 'is_demo' = 'true'
    )
    and case p_kind
      when 'prompt' then exists (select 1 from public.prompts p where p.id = p_id and p.user_id = p_user_id)
      when 'pack' then exists (
        select 1
        from public.pack_prompts pp
        join public.packs k on k.id = pp.pack_id
        where pp.id = p_id
          and ((pp.is_free_sample and k.is_published) or public.user_can_read_pack_section(p_user_id, pp.pack_id, pp.section))
      )
      else false
    end;
$$;

-- True if it was counted. Doing the same thing again within a minute (a double
-- click, a retry) counts once, except for runs.
create or replace function public.record_prompt_use(p_user_id uuid, p_kind text, p_id uuid, p_action text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.user_can_rate_prompt(p_user_id, p_kind, p_id) then
    return false;
  end if;
  if p_action <> 'run' and exists (
    select 1
    from public.prompt_uses u
    where u.user_id = p_user_id
      and u.created_at > now() - interval '1 minute'
      and u.action = p_action
      and coalesce(u.prompt_id, u.pack_prompt_id) = p_id
  ) then
    return false;
  end if;
  insert into public.prompt_uses (user_id, prompt_id, pack_prompt_id, action)
  values (p_user_id, case when p_kind = 'prompt' then p_id end, case when p_kind = 'pack' then p_id end, p_action);
  return true;
end;
$$;

-- Returns the vote's id. On a pack prompt, voting the other way changes the
-- vote, and voting the same way again takes it back (returns null).
create or replace function public.vote_on_prompt(p_user_id uuid, p_kind text, p_id uuid, p_is_up boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.user_can_rate_prompt(p_user_id, p_kind, p_id) then
    raise exception 'This user cannot vote on this prompt';
  end if;
  if p_kind = 'prompt' then
    insert into public.prompt_votes (user_id, prompt_id, is_up) values (p_user_id, p_id, p_is_up) returning id into v_id;
    return v_id;
  end if;

  delete from public.prompt_votes
  where user_id = p_user_id and pack_prompt_id = p_id and is_current and is_up = p_is_up;
  if found then
    return null;
  end if;
  insert into public.prompt_votes (user_id, pack_prompt_id, is_up)
  values (p_user_id, p_id, p_is_up)
  on conflict (user_id, pack_prompt_id) where is_current and pack_prompt_id is not null
  do update set is_up = excluded.is_up, created_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

------------------------------------------------------------------------------
-- 5. Totals
------------------------------------------------------------------------------
-- The signed-in user's own prompts that have been used or rated.
create or replace function public.prompt_feedback()
returns table (prompt_id uuid, uses bigint, thumbs_up bigint, thumbs_down bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select f.id, sum(f.used), sum(f.up), sum(f.down)
  from (
    select u.prompt_id as id, 1 as used, 0 as up, 0 as down
    from public.prompt_uses u
    where u.user_id = (select auth.uid()) and u.prompt_id is not null
    union all
    select v.prompt_id, 0, v.is_up::int, (not v.is_up)::int
    from public.prompt_votes v
    where v.user_id = (select auth.uid()) and v.prompt_id is not null and v.is_current
  ) f
  group by f.id;
$$;

-- Everyone's uses and votes on one pack. Admin only: empty for anyone else.
create or replace function public.pack_prompt_feedback(p_pack_id uuid)
returns table (pack_prompt_id uuid, uses bigint, thumbs_up bigint, thumbs_down bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select pp.id,
    (select count(*) from public.prompt_uses u where u.pack_prompt_id = pp.id),
    (select count(*) from public.prompt_votes v where v.pack_prompt_id = pp.id and v.is_current and v.is_up),
    (select count(*) from public.prompt_votes v where v.pack_prompt_id = pp.id and v.is_current and not v.is_up)
  from public.pack_prompts pp
  where pp.pack_id = p_pack_id and (select public.is_admin());
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.retire_prompt_votes()',
    'public.user_can_rate_prompt(uuid, text, uuid)',
    'public.record_prompt_use(uuid, text, uuid, text)',
    'public.vote_on_prompt(uuid, text, uuid, boolean)',
    'public.prompt_feedback()',
    'public.pack_prompt_feedback(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
grant execute on function public.prompt_feedback(), public.pack_prompt_feedback(uuid) to authenticated;
