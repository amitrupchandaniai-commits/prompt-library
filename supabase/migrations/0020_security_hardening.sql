-- Security hardening (Nov 2026 review). Four independent fixes:
--   1. ai_usage_log: non-negative values + server-write only
--   2. public.is_admin() helper for RLS
--   3. Prompt Scout tables: admin-only instead of every authenticated user
--   4. Demo account: password/email/phone can't be changed by the visitor

------------------------------------------------------------------------------
-- 1. ai_usage_log
------------------------------------------------------------------------------
-- The daily AI spend cap (lib/ai/rate-limit.ts) sums this table, and
-- "ai_usage_log_insert_own" let any signed-in user insert their own rows
-- straight from the browser, including a large negative cost_usd that wipes
-- out the day's spend. Inserts now happen only through the service role
-- (lib/ai/usage.ts); users keep read access to their own rows for /costs.

-- Neutralise any negative rows already present (kept for audit, not deleted)
-- so the constraint below can be added.
update public.ai_usage_log
set
  error = trim(both ' ' from coalesce(error, '') || ' [neutralised by 0020: cost_usd was ' || cost_usd::text || ']'),
  cost_usd = 0
where cost_usd < 0;

update public.ai_usage_log set input_tokens = 0 where input_tokens < 0;
update public.ai_usage_log set output_tokens = 0 where output_tokens < 0;
update public.ai_usage_log set latency_ms = 0 where latency_ms < 0;

alter table public.ai_usage_log
  add constraint ai_usage_log_cost_usd_nonnegative check (cost_usd >= 0),
  add constraint ai_usage_log_input_tokens_nonnegative check (input_tokens >= 0),
  add constraint ai_usage_log_output_tokens_nonnegative check (output_tokens >= 0),
  add constraint ai_usage_log_latency_ms_nonnegative check (latency_ms >= 0);

drop policy if exists "ai_usage_log_insert_own" on public.ai_usage_log;
-- No insert/update/delete policies exist any more, so RLS already denies those
-- to anon/authenticated. Revoking the table privileges as well means a future
-- permissive policy can't silently reopen it.
revoke insert, update, delete, truncate on public.ai_usage_log from anon, authenticated;

------------------------------------------------------------------------------
-- 2. is_admin() helper
------------------------------------------------------------------------------
-- security definer so policies can read profiles.is_admin regardless of the
-- caller's own profiles policies. is_admin itself can't be self-granted
-- (trigger from 0016).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

------------------------------------------------------------------------------
-- 3. Prompt Scout: admin-only
------------------------------------------------------------------------------
-- 0011/0017 let every authenticated user read and write sources, runs, the
-- review queue and trends. That was a single-user simplification; with the
-- public demo account and other users it isn't safe. The app also gates these
-- pages/actions with requireAdmin(). Trigger.dev jobs use the service role and
-- are unaffected.

drop policy if exists "sources_all_authenticated" on public.sources;
create policy "sources_all_admin" on public.sources
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "research_runs_all_authenticated" on public.research_runs;
create policy "research_runs_all_admin" on public.research_runs
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "research_candidates_all_authenticated" on public.research_candidates;
create policy "research_candidates_all_admin" on public.research_candidates
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "processed_content_all_authenticated" on public.processed_content;
create policy "processed_content_all_admin" on public.processed_content
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "trends_all_authenticated" on public.trends;
create policy "trends_all_admin" on public.trends
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

------------------------------------------------------------------------------
-- 4. Demo account credential lock
------------------------------------------------------------------------------
-- A demo visitor holds a real session, so they can call the Supabase Auth API
-- directly (supabase.auth.updateUser) and change the shared password or email,
-- locking everyone else out. App-level checks can't stop that, so it's
-- enforced here. The demo user is flagged with app_metadata.is_demo = true
-- (service-role only; set by scripts/create-demo-user.mjs and below).
--
-- To rotate the demo password deliberately: in one admin call, set
-- app_metadata.is_demo = false together with the new password, then set it
-- back to true (or just re-run scripts/create-demo-user.mjs).
create or replace function public.prevent_demo_credential_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.raw_app_meta_data ->> 'is_demo', '') = 'true'
     and coalesce(new.raw_app_meta_data ->> 'is_demo', '') = 'true'
     and (
       new.encrypted_password is distinct from old.encrypted_password
       or new.email is distinct from old.email
       or new.phone is distinct from old.phone
       or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change)
       or (coalesce(new.phone_change, '') <> '' and new.phone_change is distinct from old.phone_change)
     )
  then
    raise exception 'The demo account''s credentials cannot be changed'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_demo_credential_change() from public, anon, authenticated;

drop trigger if exists auth_users_prevent_demo_credential_change on auth.users;
create trigger auth_users_prevent_demo_credential_change
  before update on auth.users
  for each row
  execute function public.prevent_demo_credential_change();

-- Flag the existing demo account (email from scripts/create-demo-user.mjs).
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"is_demo": true}'::jsonb
where email = 'demo@amitrupchandani.com';
