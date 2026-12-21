-- A score for each model on pack prompts, and how many times each was run.
--
-- Adds three columns and updates one trigger function; no existing value
-- changes. Apply this BEFORE running the pack test script from this version:
-- it saves the new columns. The app doesn't read them yet.
--
-- haiku_score and sonnet_score are each model's LOWEST score across its runs.
-- test_score (0023) stays the higher of the two, so the pack page is unchanged.
--
-- Access is unchanged. Row-level security on pack_prompts (0022) decides who
-- sees a row, and no user, the demo account included, can write to the table.

alter table public.pack_prompts
  add column haiku_score smallint check (haiku_score between 0 and 10),
  add column sonnet_score smallint check (sonnet_score between 0 and 10),
  add column test_runs smallint check (test_runs >= 1);

-- A score belongs to the text that was tested (0023). The new columns are
-- dropped with the rest when the prompt or its example input is edited.
create or replace function public.clear_stale_pack_test()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.prompt_text is distinct from old.prompt_text
    or new.example_input is distinct from old.example_input then
    new.example_output := null;
    new.test_score := null;
    new.best_model := null;
    new.haiku_score := null;
    new.sonnet_score := null;
    new.test_runs := null;
  end if;
  return new;
end;
$$;

revoke execute on function public.clear_stale_pack_test() from public, anon, authenticated;
