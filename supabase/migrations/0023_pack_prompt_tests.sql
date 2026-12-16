-- Example answer, score and best model on pack prompts.
--
-- Adds three columns and one trigger; no existing value changes. Apply this
-- BEFORE deploying the code that uses it: the pack page selects the columns.
--
-- Access is unchanged. Row-level security on pack_prompts (0022) decides who
-- sees a row, so the example answer is as locked as the prompt itself, and no
-- user, the demo account included, can write to the table.

alter table public.pack_prompts
  add column example_output text,
  add column test_score smallint check (test_score between 0 and 10),
  add column best_model text;

-- A score belongs to the text that was tested. When the prompt or its example
-- input is edited, drop the old result instead of showing it on new text.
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
  end if;
  return new;
end;
$$;

revoke execute on function public.clear_stale_pack_test() from public, anon, authenticated;

create trigger pack_prompts_clear_stale_test
  before update on public.pack_prompts
  for each row execute function public.clear_stale_pack_test();
