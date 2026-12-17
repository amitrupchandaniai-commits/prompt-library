-- Personal access tokens, so a user's own tools (Claude, Cursor, the Chrome
-- extension) can search and read their prompts. Read-only: nothing a token can
-- reach writes to the library.
--
-- Adds two tables and six functions. It also rewrites can_read_pack_section()
-- (0022) to share one access rule with the new functions; who can read what
-- doesn't change.

------------------------------------------------------------------------------
-- 1. Tables
------------------------------------------------------------------------------
create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  -- SHA-256 of the token. The token itself is shown once and never stored.
  token_hash text not null unique,
  -- Last four characters, so the user can tell tokens apart.
  hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index api_tokens_user_id_idx on public.api_tokens (user_id);

-- Requests in the current minute, per user rather than per token, so making
-- more tokens doesn't raise the limit.
create table public.api_rate_limits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  requests int not null
);

------------------------------------------------------------------------------
-- 2. Row-level security: users see their own tokens; only the server writes
------------------------------------------------------------------------------
alter table public.api_tokens enable row level security;
alter table public.api_rate_limits enable row level security;
revoke all on public.api_tokens, public.api_rate_limits from anon, authenticated;
grant all on public.api_tokens, public.api_rate_limits to service_role;

-- Every column except the hash.
grant select (id, user_id, name, hint, created_at, last_used_at) on public.api_tokens to authenticated;

create policy "api_tokens_select_own" on public.api_tokens
  for select to authenticated using ((select auth.uid()) = user_id);

------------------------------------------------------------------------------
-- 3. One rule for who can read a pack prompt
------------------------------------------------------------------------------
create or replace function public.user_can_read_pack_section(p_user_id uuid, p_pack_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
      select 1 from auth.users u where u.id = p_user_id and u.raw_app_meta_data ->> 'is_demo' = 'true'
    )
    and exists (
      select 1
      from public.entitlements e
      join public.packs p on p.id = p_pack_id
      where e.user_id = p_user_id
        and (e.expires_at is null or e.expires_at > now())
        and (
          (e.pack_id = p.id and (e.edition = 'kit' or p_section = 'core'))
          or (e.pack_id is null and p.is_published)
        )
    );
$$;

create or replace function public.can_read_pack_section(p_pack_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.user_can_read_pack_section((select auth.uid()), p_pack_id, p_section);
$$;

------------------------------------------------------------------------------
-- 4. Tokens
------------------------------------------------------------------------------
-- Returns the new token's id, or null if the user already has 10. The demo
-- account is shared with strangers, so it can't have any.
create or replace function public.create_api_token(p_user_id uuid, p_name text, p_token_hash text, p_hint text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if exists (select 1 from auth.users u where u.id = p_user_id and u.raw_app_meta_data ->> 'is_demo' = 'true') then
    raise exception 'The demo account cannot create tokens';
  end if;
  perform pg_advisory_xact_lock(hashtext('create_api_token' || p_user_id::text));
  if (select count(*) from public.api_tokens t where t.user_id = p_user_id) >= 10 then
    return null;
  end if;
  insert into public.api_tokens (user_id, name, token_hash, hint)
  values (p_user_id, p_name, p_token_hash, p_hint)
  returning id into v_id;
  return v_id;
end;
$$;

-- Checks a token and counts the request. Null if the token doesn't exist (or
-- was revoked), otherwise {user_id, allowed, retry_after}.
create or replace function public.use_api_token(p_token_hash text, p_per_minute int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_start timestamptz;
  v_requests int;
begin
  update public.api_tokens set last_used_at = now() where token_hash = p_token_hash returning user_id into v_user_id;
  if v_user_id is null then
    return null;
  end if;

  insert into public.api_rate_limits as r (user_id, window_start, requests)
  values (v_user_id, now(), 1)
  on conflict (user_id) do update
  set window_start = case when r.window_start <= now() - interval '1 minute' then now() else r.window_start end,
      requests = case when r.window_start <= now() - interval '1 minute' then 1 else r.requests + 1 end
  returning window_start, requests into v_start, v_requests;

  return jsonb_build_object(
    'user_id', v_user_id,
    'allowed', v_requests <= p_per_minute,
    'retry_after', greatest(1, ceil(extract(epoch from v_start + interval '1 minute' - now())))::int
  );
end;
$$;

------------------------------------------------------------------------------
-- 5. Search and read, for a given user
------------------------------------------------------------------------------
-- Everything one user can read: their own prompts that aren't archived, and
-- pack prompts under the same rule as the pack_prompts policy in 0022.
create or replace function public.readable_prompts(p_user_id uuid)
returns table (
  kind text, id uuid, title text, description text, prompt_text text, source text,
  example_input text, tip text, updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select 'prompt', p.id, p.title, p.description, p.prompt_text, 'My library', p.example_input, p.instructions, p.updated_at
  from public.prompts p
  where p.user_id = p_user_id and not p.is_archived
  union all
  select 'pack', pp.id, pp.title, pp.purpose, pp.prompt_text, k.name, pp.example_input, pp.tip, pp.updated_at
  from public.pack_prompts pp
  join public.packs k on k.id = pp.pack_id
  where (pp.is_free_sample and k.is_published)
    or public.user_can_read_pack_section(p_user_id, pp.pack_id, pp.section);
$$;

-- Prompts containing every word, title matches first. No words = newest first.
create or replace function public.search_readable_prompts(p_user_id uuid, p_query text, p_limit int)
returns table (kind text, id uuid, title text, description text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  with words as (
    select lower(w) as word from regexp_split_to_table(trim(p_query), '\s+') w where w <> '' limit 10
  )
  select r.kind, r.id, r.title, r.description, r.source
  from public.readable_prompts(p_user_id) r
  where not exists (
    select 1 from words
    where position(word in lower(concat_ws(' ', r.title, r.description, r.prompt_text, r.source))) = 0
  )
  order by
    (select count(*) from words where position(word in lower(r.title)) > 0) desc,
    r.updated_at desc,
    r.id
  limit least(greatest(p_limit, 1), 50);
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.user_can_read_pack_section(uuid, uuid, text)',
    'public.create_api_token(uuid, text, text, text)',
    'public.use_api_token(text, int)',
    'public.readable_prompts(uuid)',
    'public.search_readable_prompts(uuid, text, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
