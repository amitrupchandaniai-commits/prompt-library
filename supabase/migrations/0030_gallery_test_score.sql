-- For rewriting the weak gallery prompts (scripts/rewrite-gallery.ts).
--
-- 1. gallery_prompts.test_score: the grader's 0 to 10 score for the example
--    answer, as on pack_prompts. Empty for prompts that were never tested.
-- 2. gallery_prompts_backup: each row exactly as it was before the script
--    changed it, so a rewrite can be undone. One row per prompt, written once.
--
-- Nothing existing is changed or removed. Gallery prompts stay read-only for
-- signed-in users (0018). The backup table has row-level security on and no
-- policies, so nobody signed in or out, the demo account included, can read or
-- write it. Only the server (service role) can.

alter table public.gallery_prompts
  add column test_score smallint check (test_score between 0 and 10);

create table public.gallery_prompts_backup (
  -- No foreign key: the backup must outlive the prompt it came from.
  gallery_prompt_id uuid primary key,
  original jsonb not null,
  backed_up_at timestamptz not null default now()
);

alter table public.gallery_prompts_backup enable row level security;
revoke all on public.gallery_prompts_backup from anon, authenticated;
