-- Paid packs, Pro subscription, unlock codes and monthly AI limits.
--
-- Only adds tables, functions and policies; no existing table or row changes.
-- Apply this BEFORE deploying the code that uses it: every AI feature reserves
-- its run through reserve_ai_run() and refuses to run without it.
--
-- No pack prompt text belongs in this file or anywhere in this (public)
-- repository. It's loaded separately with scripts/load-pack.mjs.

------------------------------------------------------------------------------
-- 1. Packs and their prompts
------------------------------------------------------------------------------
create table public.packs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text,
  -- One-time prices in US cents. Null kit price = no workflow-kit edition.
  core_price_cents int not null default 2900 check (core_price_cents >= 100),
  kit_price_cents int default 4900 check (kit_price_cents > core_price_cents),
  is_published boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger packs_set_updated_at
  before update on public.packs
  for each row execute function public.set_updated_at();

create table public.pack_prompts (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs (id) on delete cascade,
  -- 'kit' prompts need the workflow-kit edition (or Pro).
  section text not null default 'core' check (section in ('core', 'kit')),
  position int not null default 0,
  title text not null,
  purpose text,
  prompt_text text not null,
  example_input text,
  tip text,
  framework text,
  is_free_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets the loader be re-run to update a pack.
  unique (pack_id, title)
);

create index pack_prompts_pack_position_idx on public.pack_prompts (pack_id, section, position);

create trigger pack_prompts_set_updated_at
  before update on public.pack_prompts
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- 2. Stripe records
------------------------------------------------------------------------------
-- livemode keeps test and live data apart, so switching to live keys never
-- reuses a test customer or honours a test payment as credit.
create table public.stripe_customers (
  user_id uuid not null references auth.users (id) on delete cascade,
  livemode boolean not null,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now(),
  primary key (user_id, livemode)
);

create table public.subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  stripe_customer_id text not null,
  status text not null,
  billing_interval text not null check (billing_interval in ('month', 'year')),
  current_period_end timestamptz not null,
  cancels_at timestamptz,
  livemode boolean not null,
  -- When this state was read from Stripe. Older reads never overwrite newer ones.
  synced_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index subscriptions_user_id_idx on public.subscriptions (user_id);

create table public.pack_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  pack_id uuid not null references public.packs (id) on delete restrict,
  edition text not null check (edition in ('core', 'kit')),
  amount_cents int not null check (amount_cents >= 0),
  currency text not null,
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text unique,
  livemode boolean not null,
  status text not null default 'paid' check (status in ('paid', 'disputed', 'refunded')),
  -- Set once the price has been taken off a Pro subscription.
  credit_used_at timestamptz,
  credit_subscription_id text,
  purchased_at timestamptz not null default now()
);

create index pack_purchases_user_id_idx on public.pack_purchases (user_id, purchased_at desc);
create index pack_purchases_pack_id_idx on public.pack_purchases (pack_id);

-- Webhook events already handled, so a repeat delivery is skipped.
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

------------------------------------------------------------------------------
-- 3. Unlock codes
------------------------------------------------------------------------------
create table public.unlock_code_batches (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  channel text not null check (channel in ('etsy', 'gumroad', 'other')),
  pack_id uuid not null references public.packs (id) on delete restrict,
  edition text not null check (edition in ('core', 'kit')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index unlock_code_batches_pack_id_idx on public.unlock_code_batches (pack_id);
create index unlock_code_batches_created_by_idx on public.unlock_code_batches (created_by);

create table public.unlock_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.unlock_code_batches (id) on delete cascade,
  -- SHA-256 of the code. The code itself is shown once and never stored.
  code_hash text not null unique,
  redeemed_by uuid references auth.users (id) on delete set null,
  -- Stays set if the redeemer's account is deleted, so the code stays used.
  redeemed_at timestamptz
);

create index unlock_codes_batch_id_idx on public.unlock_codes (batch_id);
create index unlock_codes_redeemed_by_idx on public.unlock_codes (redeemed_by);

------------------------------------------------------------------------------
-- 4. Entitlements
------------------------------------------------------------------------------
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Null = every published pack, now and in future (Pro).
  pack_id uuid references public.packs (id) on delete cascade,
  edition text not null default 'core' check (edition in ('core', 'kit')),
  source text not null check (source in ('purchase', 'subscription', 'code')),
  -- Null = never expires. Ending an entitlement sets this to now().
  expires_at timestamptz,
  purchase_id uuid unique references public.pack_purchases (id) on delete cascade,
  stripe_subscription_id text unique references public.subscriptions (stripe_subscription_id) on delete cascade,
  unlock_code_id uuid unique references public.unlock_codes (id) on delete restrict,
  created_at timestamptz not null default now(),
  check ((source = 'subscription') = (pack_id is null)),
  check ((source = 'purchase') = (purchase_id is not null)),
  check ((source = 'subscription') = (stripe_subscription_id is not null)),
  check ((source = 'code') = (unlock_code_id is not null))
);

create index entitlements_user_id_idx on public.entitlements (user_id);
create index entitlements_pack_id_idx on public.entitlements (pack_id);

-- Security definer so the answer never depends on the caller's own policies.
-- The demo account is refused even if it somehow holds an entitlement.
create or replace function public.can_read_pack_section(p_pack_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not public.is_demo_user() and exists (
    select 1
    from public.entitlements e
    join public.packs p on p.id = p_pack_id
    where e.user_id = (select auth.uid())
      and (e.expires_at is null or e.expires_at > now())
      and (
        (e.pack_id = p.id and (e.edition = 'kit' or p_section = 'core'))
        or (e.pack_id is null and p.is_published)
      )
  );
$$;

revoke execute on function public.can_read_pack_section(uuid, text) from public, anon;
grant execute on function public.can_read_pack_section(uuid, text) to authenticated;

-- How many prompts a pack holds, without showing their titles.
create or replace function public.pack_prompt_counts()
returns table (pack_id uuid, section text, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select pp.pack_id, pp.section, count(*)
  from public.pack_prompts pp
  join public.packs p on p.id = pp.pack_id
  where p.is_published
    or public.is_admin()
    or public.can_read_pack_section(p.id, 'core')
  group by pp.pack_id, pp.section;
$$;

revoke execute on function public.pack_prompt_counts() from public, anon;
grant execute on function public.pack_prompt_counts() to authenticated;

------------------------------------------------------------------------------
-- 5. AI runs
------------------------------------------------------------------------------
-- One row per button press. The row is reserved before any AI call, with the
-- most it could cost, so parallel presses can't slip past a limit.
create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null,
  -- False for Prompt Scout, which only counts toward the site-wide cap.
  counts_toward_user boolean not null,
  reserved_usd numeric(10, 6) not null check (reserved_usd >= 0),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index ai_runs_user_created_idx on public.ai_runs (user_id, created_at);
create index ai_runs_open_idx on public.ai_runs (created_at) where finished_at is null;

-- A user's runs and spend since a moment. Includes what unfinished runs have
-- reserved; a run that never finished stops holding its reservation after 15
-- minutes (longer than any request can last).
create or replace function public.ai_usage_since(p_user_id uuid, p_since timestamptz)
returns table (runs bigint, spent_usd numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.ai_runs r
      where r.user_id = p_user_id and r.counts_toward_user and r.created_at >= p_since),
    (select coalesce(sum(l.cost_usd), 0) from public.ai_usage_log l
      where l.user_id = p_user_id and l.created_at >= p_since
        and l.feature not in ('prompt_scout', 'trend_detection'))
    + (select coalesce(sum(r.reserved_usd), 0) from public.ai_runs r
      where r.user_id = p_user_id and r.counts_toward_user and r.finished_at is null
        and r.created_at > now() - interval '15 minutes');
$$;

-- p_user_cap null = only the site-wide cap applies. p_run_limit null = no run limit.
create or replace function public.reserve_ai_run(
  p_user_id uuid,
  p_feature text,
  p_max_cost numeric,
  p_run_limit int,
  p_user_cap numeric,
  p_user_since timestamptz,
  p_site_cap numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_runs bigint;
  v_user_spent numeric;
  v_left numeric;
  v_id uuid;
begin
  -- One reservation at a time, so each sees the ones before it.
  perform pg_advisory_xact_lock(hashtext('reserve_ai_run'));

  if p_user_cap is not null then
    select u.runs, u.spent_usd into v_runs, v_user_spent
    from public.ai_usage_since(p_user_id, p_user_since) u;

    if p_run_limit is not null and v_runs >= p_run_limit then
      return jsonb_build_object('reason', 'run_limit');
    end if;
    v_left := greatest(0, p_user_cap - v_user_spent);
    if v_left <= 0 or p_max_cost > v_left then
      return jsonb_build_object('reason', 'user_cap', 'left_usd', v_left);
    end if;
  end if;

  select greatest(0, p_site_cap
    - (select coalesce(sum(l.cost_usd), 0) from public.ai_usage_log l
        where l.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc')
    - (select coalesce(sum(r.reserved_usd), 0) from public.ai_runs r
        where r.finished_at is null and r.created_at > now() - interval '15 minutes'))
  into v_left;
  if v_left <= 0 or p_max_cost > v_left then
    return jsonb_build_object('reason', 'site_cap');
  end if;

  insert into public.ai_runs (user_id, feature, counts_toward_user, reserved_usd)
  values (p_user_id, p_feature, p_user_cap is not null, p_max_cost)
  returning id into v_id;
  return jsonb_build_object('run_id', v_id);
end;
$$;

------------------------------------------------------------------------------
-- 6. Server-only functions that grant and end access
------------------------------------------------------------------------------
create or replace function public.fulfil_pack_purchase(
  p_user_id uuid,
  p_pack_id uuid,
  p_edition text,
  p_amount_cents int,
  p_currency text,
  p_session_id text,
  p_payment_intent_id text,
  p_livemode boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase_id uuid;
begin
  insert into public.pack_purchases
    (user_id, pack_id, edition, amount_cents, currency, stripe_checkout_session_id, stripe_payment_intent_id, livemode)
  values
    (p_user_id, p_pack_id, p_edition, p_amount_cents, p_currency, p_session_id, p_payment_intent_id, p_livemode)
  on conflict (stripe_checkout_session_id) do nothing
  returning id into v_purchase_id;

  if v_purchase_id is not null then
    insert into public.entitlements (user_id, pack_id, edition, source, purchase_id)
    values (p_user_id, p_pack_id, p_edition, 'purchase', v_purchase_id);
  end if;
end;
$$;

-- Refunds are final. A dispute suspends access and winning it restores it.
create or replace function public.set_purchase_status(p_payment_intent_id text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase_id uuid;
begin
  update public.pack_purchases
  set status = p_status
  where stripe_payment_intent_id = p_payment_intent_id
    and status <> 'refunded'
    and status <> p_status
  returning id into v_purchase_id;

  if v_purchase_id is not null then
    update public.entitlements
    set expires_at = case when p_status = 'paid' then null else now() end
    where purchase_id = v_purchase_id;
  end if;
end;
$$;

create or replace function public.sync_subscription(
  p_subscription_id text,
  p_user_id uuid,
  p_customer_id text,
  p_status text,
  p_billing_interval text,
  p_current_period_end timestamptz,
  p_cancels_at timestamptz,
  p_livemode boolean,
  p_access_until timestamptz,
  p_synced_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.subscriptions as s
    (stripe_subscription_id, user_id, stripe_customer_id, status, billing_interval,
     current_period_end, cancels_at, livemode, synced_at)
  values
    (p_subscription_id, p_user_id, p_customer_id, p_status, p_billing_interval,
     p_current_period_end, p_cancels_at, p_livemode, p_synced_at)
  on conflict (stripe_subscription_id) do update
  set status = excluded.status,
      billing_interval = excluded.billing_interval,
      current_period_end = excluded.current_period_end,
      cancels_at = excluded.cancels_at,
      synced_at = excluded.synced_at
  where s.synced_at <= excluded.synced_at;

  if found then
    insert into public.entitlements (user_id, pack_id, edition, source, stripe_subscription_id, expires_at)
    values (p_user_id, null, 'kit', 'subscription', p_subscription_id, p_access_until)
    on conflict (stripe_subscription_id) do update set expires_at = excluded.expires_at;
  end if;
end;
$$;

create or replace function public.create_unlock_codes(
  p_label text,
  p_channel text,
  p_pack_id uuid,
  p_edition text,
  p_created_by uuid,
  p_code_hashes text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch_id uuid;
begin
  insert into public.unlock_code_batches (label, channel, pack_id, edition, created_by)
  values (p_label, p_channel, p_pack_id, p_edition, p_created_by)
  returning id into v_batch_id;

  insert into public.unlock_codes (batch_id, code_hash)
  select v_batch_id, h from unnest(p_code_hashes) h;
  return v_batch_id;
end;
$$;

-- Returns {status: redeemed | already_owned | invalid, slug}. A code for
-- something the user already owns for good is left unused.
create or replace function public.redeem_unlock_code(p_user_id uuid, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code record;
begin
  -- The row lock makes a second redemption wait, then see redeemed_at set.
  select c.id, c.redeemed_at, b.pack_id, b.edition, p.slug
  into v_code
  from public.unlock_codes c
  join public.unlock_code_batches b on b.id = c.batch_id
  join public.packs p on p.id = b.pack_id
  where c.code_hash = p_code_hash
  for update of c;

  if not found or v_code.redeemed_at is not null then
    return jsonb_build_object('status', 'invalid');
  end if;

  if exists (
    select 1 from public.entitlements e
    where e.user_id = p_user_id and e.pack_id = v_code.pack_id and e.expires_at is null
      and (e.edition = 'kit' or v_code.edition = 'core')
  ) then
    return jsonb_build_object('status', 'already_owned', 'slug', v_code.slug);
  end if;

  update public.unlock_codes set redeemed_by = p_user_id, redeemed_at = now() where id = v_code.id;
  insert into public.entitlements (user_id, pack_id, edition, source, unlock_code_id)
  values (p_user_id, v_code.pack_id, v_code.edition, 'code', v_code.id);
  return jsonb_build_object('status', 'redeemed', 'slug', v_code.slug);
end;
$$;

create or replace function public.unlock_code_batch_summary()
returns table (
  id uuid, label text, channel text, edition text, pack_name text,
  created_at timestamptz, total bigint, used bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.label, b.channel, b.edition, p.name, b.created_at, count(c.id), count(c.redeemed_at)
  from public.unlock_code_batches b
  join public.packs p on p.id = b.pack_id
  left join public.unlock_codes c on c.batch_id = b.id
  group by b.id, p.name
  order by b.created_at desc;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.ai_usage_since(uuid, timestamptz)',
    'public.reserve_ai_run(uuid, text, numeric, int, numeric, timestamptz, numeric)',
    'public.fulfil_pack_purchase(uuid, uuid, text, int, text, text, text, boolean)',
    'public.set_purchase_status(text, text)',
    'public.sync_subscription(text, uuid, text, text, text, timestamptz, timestamptz, boolean, timestamptz, timestamptz)',
    'public.create_unlock_codes(text, text, uuid, text, uuid, text[])',
    'public.redeem_unlock_code(uuid, text)',
    'public.unlock_code_batch_summary()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

------------------------------------------------------------------------------
-- 7. Row-level security: users only ever read; the server does all writing
------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'packs', 'pack_prompts', 'stripe_customers', 'subscriptions', 'pack_purchases',
    'stripe_events', 'unlock_code_batches', 'unlock_codes', 'entitlements', 'ai_runs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

-- Customers, webhook events, codes and AI runs stay unreadable from the browser.
grant select on public.packs, public.pack_prompts, public.entitlements,
  public.subscriptions, public.pack_purchases to authenticated;

create policy "packs_select" on public.packs
  for select to authenticated
  using (
    is_published
    or (select public.is_admin())
    or public.can_read_pack_section(id, 'core')
  );

create policy "pack_prompts_select" on public.pack_prompts
  for select to authenticated
  using (
    (is_free_sample and exists (select 1 from public.packs p where p.id = pack_id and p.is_published))
    or public.can_read_pack_section(pack_id, section)
  );

create policy "entitlements_select_own" on public.entitlements
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "subscriptions_select_own" on public.subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "pack_purchases_select_own" on public.pack_purchases
  for select to authenticated using ((select auth.uid()) = user_id);
