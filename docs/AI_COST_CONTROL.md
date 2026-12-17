# AI Cost Control

> **Status: design document only.** No AI calls exist in Phase 1 (no Builder/Improver/Tester/Prompt Scout yet), so there's nothing to meter. This documents the model so Phase 2's first AI call ships with cost tracking already wired, instead of bolting it on afterward.

## 1. Principle

Every AI call, from every feature, is logged before it's trusted. Cost tracking is not optional instrumentation added later — the `AIProvider` abstraction (`ARCHITECTURE.md` §2) logs on every call by construction, so a feature can't accidentally ship without it.

## 2. `ai_usage_log` (future table, see `DATABASE.md`)

Every call records: feature (`prompt_builder | prompt_improver | prompt_tester | prompt_scout | classification | ...`), provider, model, user_id (nullable for system/agent calls), research_run_id (nullable), input_tokens, output_tokens, latency_ms, cost_usd (computed from published per-model pricing at call time), created_at, and whether the call errored.

## 3. Budget Enforcement (Prompt Scout, spec §41)

- Default weekly AI budget: **$10**, configurable in Settings → Costs, along with max tokens, max candidates, max sources.
- The pipeline checks cumulative `cost_usd` for the current run against the budget **before** each non-critical step (e.g. before optionally improving a candidate that already passed quality scoring). Critical steps already committed (finishing the analysis of a candidate already fetched) are allowed to complete rather than left half-done.
- On budget exhaustion: stop starting new non-critical work, save all progress so far, generate a partial weekly report explicitly marked partial, and notify the admin (in-app + run record flag).

### Limits per user and for the whole site (`lib/ai/limits.ts`)

| Plan | Limit | Period (UTC) |
|---|---|---|
| Free | 5 runs, and at most $0.50 | Calendar month |
| Pro | $3, any number of runs | Calendar month |
| Demo account | $0.25 | Day |
| Whole site | `SITE_DAILY_AI_CAP_USD` ($5 if not set) | Day |

- One button press in the Builder, Improver, Tester or prompt tests is one run, however many AI calls it makes.
- Before any AI call, `reserve_ai_run()` reserves the most the run could cost. The run doesn't start if that is more than what is left for the user or the site. Runs in progress count, so parallel presses can't pass a limit.
- A run that gives no result isn't counted as a run. Anything it spent still counts toward the dollar limits.
- If the limits can't be checked, nothing runs.
- Prompt Scout and trend detection, started in the app, check only the site-wide cap. The weekly Trigger.dev jobs aren't stopped by it, but their spending counts toward it.
- Embeddings (search and saving prompts) aren't logged or limited.

## 4. Dashboards (spec §43, built in Phase 6)

- Daily / Weekly / Monthly AI cost
- Cost by feature
- Cost by model/provider
- Cost by research run (Prompt Scout)

All derived from `ai_usage_log` — no separate ledger to keep in sync.

## 5. Provider Pricing

Per-model input/output token pricing is kept in a small config map (`lib/ai/pricing.ts`, added in Phase 2) rather than hardcoded per call site, so a price change or new model is a one-line update. Costs are computed at call time from actual token usage returned by the provider API, not estimated from text length.

## 6. Prompt Tests

Each test case makes two AI calls: the chosen model answers the prompt (`prompt_test`), then Claude Sonnet 5.5 grades the answer (`prompt_test_grader`). Both are logged in `ai_usage_log` and count toward the limits in §3.

A run has at most 10 cases. It doesn't start if its maximum cost is more than what is left. On the Free plan's $0.50, that rules out larger runs on Opus and Sonnet. The maximum assumes every call uses its full output limit, so real runs cost much less.

| Model tested | Measured, 5 cases | Maximum, 5 cases | Maximum, 10 cases |
|---|---|---|---|
| Claude Haiku 5.5 | $0.07 | $0.17 | $0.33 |
| Claude Sonnet 5.5 | $0.04 | $0.37 | $0.74 |
| Claude Opus 5.5 | $0.16 | $0.58 | $1.16 |

Measured figures are one real test case per model (a short customer email) on 2026-12-16, multiplied by 5. Expect them to vary: grading alone cost between $0.004 and $0.014 per case. Longer prompts and answers cost more. Prices are in `lib/ai/pricing.ts`.

## 7. Prompt Tester

The Prompt Tester page offers the same three models. Each selected model makes one call, logged as `prompt_tester` and counted toward the limits in §3. As with prompt tests, nothing runs if the maximum cost of the selected models is more than what is left. The server only accepts models from the list, because a model with no known price would be logged as free.

## 8. Best model for a prompt

A prompt's page recommends a model from its own history and makes no AI calls (`lib/prompt-tests/recommend.ts`). It compares each model's latest test scores on the newest version tested on two or more models, using only the test cases they share. The cheapest model within 0.5 points of the top score wins. Cost per run is the average of the last 100 logged answers to that prompt, without grading.
