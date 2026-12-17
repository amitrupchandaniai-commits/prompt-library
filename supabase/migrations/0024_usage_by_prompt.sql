-- Says which library prompt an AI call was for, so a prompt page can show what
-- each model costs per run (Prompt Tester and prompt tests).
--
-- Apply this BEFORE deploying the code that uses it: AI calls write the column.
-- Access is unchanged: users read their own rows, only the server writes (0020).

alter table public.ai_usage_log
  add column prompt_id uuid references public.prompts (id) on delete set null;

create index ai_usage_log_prompt_id_idx on public.ai_usage_log (prompt_id, created_at desc)
  where prompt_id is not null;

-- Link past prompt test answers to their prompt, when only one prompt was being
-- tested by that user on that model at the time. Nothing else is changed.
-- Past Prompt Tester calls left no trace of their prompt, so they stay unlinked.
update public.ai_usage_log l
set prompt_id = m.prompt_id
from (
  select l2.id, (array_agg(r.prompt_id))[1] as prompt_id
  from public.ai_usage_log l2
  join public.prompt_test_runs r
    on r.user_id = l2.user_id
    and r.model = l2.model
    and l2.created_at between r.created_at and r.created_at + interval '5 minutes'
  where l2.feature = 'prompt_test'
  group by l2.id
  having count(distinct r.prompt_id) = 1
) m
where l.id = m.id;
