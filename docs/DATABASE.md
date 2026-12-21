# Database Schema

Supabase Postgres 17. Extensions enabled: `pgcrypto` (uuid generation), `pg_trgm` (keyword search), `vector` (pgvector — enabled now, unused until Phase 3).

Every table with a `user_id` column has Row Level Security enabled with a policy restricting `SELECT/INSERT/UPDATE/DELETE` to `auth.uid() = user_id`, unless noted otherwise. No table is ever readable/writable by the anonymous role.

## Phase 1 Tables (created by migrations 0001–0006)

### `profiles`
1:1 with `auth.users`, created via trigger on signup.
| column | type | notes |
|---|---|---|
| id | uuid PK, references auth.users(id) | |
| display_name | text | |
| avatar_url | text | |
| personalization_enabled | boolean default true | spec §44 — kill switch for future recommendation features |
| created_at / updated_at | timestamptz | |

RLS: user reads/writes only their own row.

### `categories`
Global taxonomy (spec §8), not user-scoped. Seeded with the fixed list from the spec in migration 0006.
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| name | text unique | |
| slug | text unique | |
| description | text | |
| sort_order | int | |
| created_at | timestamptz | |

RLS: `SELECT` allowed for any authenticated user; `INSERT/UPDATE/DELETE` denied to authenticated role (service role only) — there's no admin UI yet, so writes happen only via migration/seed today. Documented here so Phase-N admin UI knows the constraint to lift.

### `tags`
User-scoped, created ad hoc.
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid references auth.users | |
| name | text | |
| created_at | timestamptz | |

Unique constraint on `(user_id, lower(name))`. RLS: owner only.

### `prompts`
The full column set from spec §7. Columns are grouped below by when they become active; **all are created now** to avoid a disruptive migration when Prompt Scout ships, but only the "Phase 1 active" group is read/written by the Phase 1 UI — the rest stay `null`/default.

**Phase 1 active columns:**
id, user_id, title, slug, description, prompt_text, category_id, subcategory, use_case, industry, difficulty, prompt_type, recommended_models (text[]), variables (jsonb), example_input, example_output, instructions, notes, is_original (default true), is_archived (default false), user_rating (smallint 1–5, nullable), created_at, updated_at.

**Reserved for later phases (nullable/defaulted, not exposed in Phase 1 UI):**
tested_models (text[]), source_id, source_url, source_name, source_author, source_publication_date, discovered_at, original_prompt, improved_prompt, quality_score, clarity_score, specificity_score, context_score, structure_score, reusability_score, originality_score, practical_value_score, favorite_count, usage_count, is_ai_discovered (default false), is_ai_improved (default false), is_verified (default false), is_duplicate (default false), verification_status, google_sheet_row_id, google_drive_file_id, last_verified_at, embedding (vector(1536), added as a column in Phase 3 migration, not Phase 1).

RLS: owner only for all operations.
Indexes: `(user_id)`, `(category_id)`, unique `(user_id, slug)`, `(created_at)`, GIN trigram indexes on `title` and `prompt_text` for `ILIKE` search.

**`embedding vector(1536)`** (Phase 3, active) — OpenAI `text-embedding-3-small` embedding of `title + description + prompt_text`, regenerated on every save that changes the text. Nullable: prompts saved before Phase 3, or saved without `OPENAI_API_KEY` configured, have no embedding and are simply excluded from semantic search results until backfilled (`npm run backfill-embeddings`) or re-saved. No ANN index (ivfflat/hnsw) yet — a linear scan is fine at personal-library scale; add one if the library grows into the thousands of rows. See `match_prompts()` in migration `0010_semantic_search.sql`.

### `prompt_tags`
Join table, `(prompt_id, tag_id)` PK. RLS: owner of the referenced prompt (checked via `EXISTS` subquery).

### `collections`
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid | |
| name | text | |
| description | text | |
| created_at / updated_at | timestamptz | |

RLS: owner only.

### `collection_prompts`
Join table, `(collection_id, prompt_id)` PK, `added_at timestamptz`. RLS: owner of the referenced collection.

### `favorites`
| column | type | notes |
|---|---|---|
| user_id | uuid | |
| prompt_id | uuid | |
| created_at | timestamptz | |

PK `(user_id, prompt_id)`. RLS: owner only.

### `prompt_versions`
Append-only. A row is written on prompt creation (V1) and on every subsequent edit.
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| prompt_id | uuid | |
| version_number | int | |
| prompt_text | text | snapshot |
| title | text | snapshot |
| change_source | text | `'original' \| 'user_edit' \| 'ai_improved' \| 'ai_tested'` (last two unused until Phase 2/6) |
| created_at | timestamptz | |
| created_by | uuid | |

RLS: owner of the referenced prompt (via `EXISTS`).

### `audit_log`
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid | actor |
| action | text | e.g. `prompt.created`, `prompt.archived`, `collection.deleted` |
| object_type | text | |
| object_id | uuid | |
| previous_value | jsonb | nullable |
| new_value | jsonb | nullable |
| created_at | timestamptz | |

RLS: `SELECT` restricted to the owning user; `INSERT` only via service role (server actions write audit rows explicitly — never client-writable) so a compromised client can't forge or erase its own trail.

## Prompt Scout Tables (Phase 4, active)

Single-tenant/admin data — RLS grants full access to any authenticated user of this deployment rather than scoping by `user_id`, since there's no per-user ownership concept for a shared research pipeline (documented simplification, see `docs/AGENT_ARCHITECTURE.md`).

- **`sources`** — id, name, url, type (`rss|api|web` — only `rss` is actually fetched so far), trust_score, enabled, last_scanned_at, scan_frequency, notes.
- **`research_runs`** — id (Run ID), status (`running|completed|partial|failed`), started_at, ended_at, sources_scanned, items_discovered, items_analyzed, items_rejected, duplicates_found, published_count, pending_review_count, input_tokens, output_tokens, ai_cost_usd, errors (jsonb), triggered_by.
- **`research_candidates`** — id (Candidate ID), run_id, title, description, prompt_text, category_id, use_case, tags, quality/clarity/specificity/context/structure/reusability/originality/practical_value scores, duplicate_probability, duplicate_of_prompt_id, security_status (`passed|flagged|rejected`), security_notes, is_ai_optimized, source provenance fields (source_id/url/name/author/publication_date — always derived from the real feed item, never LLM-invented), content_hash, review_status (`pending|approved|rejected|merged` — `merged` reserved, no UI yet), reviewer_notes, recommended_action, supabase_prompt_id (set on approval).
- **`processed_content`** — source_url, content_hash, publication_date, processed_at, run_id — dedup memory so the same item is never analyzed twice across runs (spec §40); unique on `(source_url, content_hash)`.

Not yet added: `google_sheet_row_id` / `drive_report_status` columns (Phase 5).

## Prompt Tests and Frameworks (migration 0021)

- **`prompts.framework`** — nullable, one of `co-star|risen|rtf|crispe`. **`prompts.framework_parts`** — jsonb, one text value per part of that framework.
- **`prompt_test_cases`** — id, user_id, prompt_id, name, input_values (jsonb, one value per `{{VARIABLE}}`), input_text (added after the prompt), expected_points, banned_content, format_rules, created_at, updated_at. The app allows 10 per prompt.
- **`prompt_test_runs`** — id, user_id, prompt_id, prompt_version_id, version_number, provider, model, grader_model, created_at.
- **`prompt_test_results`** — id, run_id, test_case_id (set to null if the case is deleted), case_snapshot (the case as it was tested), output, score (0–10, null if it couldn't be scored), reason, error, cost_usd, latency_ms, created_at.

RLS: users see and write only their own rows. The demo account can read but not write these three tables (`is_demo_user()`); it can still save a framework on a prompt. Runs and results can't be edited or deleted by users, except by deleting the prompt.

## Packs, Pro and AI Runs (migration 0022)

- **`packs`**: slug, name, description, core and kit prices in US cents (no kit price means no workflow-kit edition), is_published, sort_order.
- **`pack_prompts`**: pack_id, section (`core|kit`), position, title, purpose, prompt_text, example_input, tip, framework, is_free_sample, and the test result: example_output, test_score (0–10), best_model (migration 0023), and haiku_score, sonnet_score (each model's lowest score across its runs) and test_runs (migration 0032). test_score is the higher of the two model scores. All are cleared when the prompt or its example input changes. Titles are unique within a pack.
- **`entitlements`**: who can open what. user_id, pack_id (null = every published pack, for Pro), edition (`core|kit`), source (`purchase|subscription|code`), expires_at (null = never).
- **`pack_purchases`**, **`subscriptions`**, **`stripe_customers`**, **`stripe_events`**: what Stripe has told the app. `livemode` keeps test and live records apart.
- **`unlock_code_batches`**, **`unlock_codes`**: single-use codes. Only a SHA-256 hash of each code is stored.
- **`ai_runs`**: one row per AI button press, reserved before the AI is called. Used for the monthly and site-wide limits.

RLS: a user can read a prompt if it's a free sample in a published pack, or if they hold an entitlement that covers its section. The demo account only ever gets free samples. Admins can read every pack prompt, so they can check a draft (migration 0029). Users can read their own entitlements, subscriptions and purchases. Customers, webhook events, codes and AI runs can't be read from the browser, and users can't write to any of these tables: all writes go through the server. `pack_prompt_counts()` gives the size of a pack without showing its titles.

Pack prompt text is never stored in this repository. See `docs/PACKS_AND_BILLING.md`.

## Access Tokens (migration 0025)

- **`api_tokens`**: id, user_id, name, token_hash (SHA-256), hint (last four characters), created_at, last_used_at. At most 10 per user, none for the demo account.
- **`api_rate_limits`**: requests per user in the current minute.

RLS: users can read their own tokens except the hash. Only the server writes. `readable_prompts()` and `search_readable_prompts()` return what a given user can read and can only be called by the server. `user_can_read_pack_section()` is the single rule for what a user has unlocked, shared with the website's policies. The admin preview (migration 0029) is added in both places. See `docs/CONNECT_OTHER_TOOLS.md`.

## Uses and Ratings (migration 0026)

- **`prompt_uses`**: user_id, prompt_id or pack_prompt_id, action (`copy`, `run`, `mcp`, `extension`), created_at. The same action on the same prompt within a minute counts once, except runs. `run` means the Prompt Tester or a chain; saved test runs don't count, because they aren't real use.
- **`prompt_votes`**: user_id, prompt_id or pack_prompt_id, is_up, is_current, created_at. On your own prompt each vote rates one result and they add up. On a pack prompt each user has one vote.

Three thumbs down on the current text flag a prompt as needing improvement (`lib/feedback.ts`). Changing the text retires its votes, so an improved prompt starts clean. `prompts.usage_count` is still unused: counting there would change `updated_at` on every copy.

RLS: users read their own rows; only the server writes, and nothing the demo account does is recorded. Totals come from `prompt_feedback()` (your own prompts) and `pack_prompt_feedback()` (admin only).

Pack prompts are edited in the private pack file, not in the app. Improve a flagged one with Prompt Improver, copy the result into the file and run `load-pack` again.

## `scout_techniques` (migration 0027)

name, name_key (unique), description, example, times_seen, run_id, source_id, source_name, source_url, created_at, last_seen_at. Techniques Prompt Scout found, admin only. A technique that turns up again adds one to `times_seen` instead of a new row. `sources.last_error` holds why the last scan failed, or null.

## Prompt Chains (migration 0028)

- **`prompt_chains`**: user_id, name, description.
- **`prompt_chain_steps`**: chain_id, position (1–5), prompt_id, input_variable (the `{{VARIABLE}}` the previous answer fills; null means it is added after the prompt). Deleting a prompt sets prompt_id to null, and the chain won't run until another is chosen.
- **`prompt_chain_test_cases`**, **`prompt_chain_test_runs`**, **`prompt_chain_test_results`**: the same as the prompt test tables, for a whole chain. A run stores `steps`, the exact prompt versions and links it tested. `step_outputs` on a result holds every step's answer; only the last is scored.

A chain has no version table. A trigger numbers each test run: the number goes up when the links or the saved version of any prompt in the chain differ from the last run. `save_prompt_chain()` saves a chain and its steps together.

RLS: users see and write only their own rows, and only their own prompts can be steps. The demo account can read but not write. Runs and results can't be edited or deleted, except by deleting the chain.

## `ai_usage_log` (Phase 2, active)

id, user_id (nullable — system/agent calls), feature (`prompt_builder|prompt_improver|prompt_scout|...`), provider, model, research_run_id (nullable, links a Prompt Scout LLM call back to its run), input_tokens, output_tokens, latency_ms, cost_usd, error (nullable), created_at. RLS: owners can read their own rows; only the server writes them. See `docs/AI_COST_CONTROL.md`. `prompt_id` (nullable, migration 0024) links Prompt Tester and prompt test calls to the library prompt they were for.

## Migration File Map

| file | contents |
|---|---|
| `0001_init.sql` | extensions, `profiles` + signup trigger, `categories`, `tags` |
| `0002_prompts.sql` | `prompts` table, full column set, indexes |
| `0003_organization.sql` | `prompt_tags`, `collections`, `collection_prompts`, `favorites` |
| `0004_versioning_audit.sql` | `prompt_versions`, `audit_log` |
| `0005_rls_policies.sql` | RLS enable + policies for every table above |
| `0006_seed_categories.sql` | inserts the fixed category list from spec §8 |
| `0007_advisor_fixes.sql` | RLS/function performance and security fixes flagged by the Supabase advisor |
| `0008_ai_usage_log.sql` | `ai_usage_log` table (Phase 2) |
| `0009_version_restore.sql` | adds `restored` to `prompt_versions.change_source` |
| `0010_semantic_search.sql` | `prompts.embedding` column + `match_prompts()` similarity search function (Phase 3) |
| `0011_prompt_scout.sql` | `sources`, `research_runs`, `research_candidates`, `processed_content` (Phase 4) |
| `0012_seed_sources.sql` | seeds the 5 verified starter sources |
| `0021_prompt_tests_and_frameworks.sql` | `prompts.framework` + `framework_parts`, `is_demo_user()`, `prompt_test_cases`, `prompt_test_runs`, `prompt_test_results` |
| `0022_packs_and_pro.sql` | packs, pack prompts, entitlements, Stripe records, unlock codes and `ai_runs`, with the functions that grant access and reserve AI runs |
| `0023_pack_prompt_tests.sql` | `example_output`, `test_score` and `best_model` on `pack_prompts` |
| `0024_usage_by_prompt.sql` | `ai_usage_log.prompt_id`, filled in for past prompt test answers |
| `0025_api_tokens.sql` | `api_tokens`, `api_rate_limits` and the functions that check tokens and search for them |
| `0026_prompt_feedback.sql` | `prompt_uses`, `prompt_votes` and the functions that record and total them |
| `0027_scout_techniques.sql` | `scout_techniques`, `sources.last_error` |
| `0028_prompt_chains.sql` | `prompt_chains`, `prompt_chain_steps`, `prompt_chain_test_cases`, `prompt_chain_test_runs`, `prompt_chain_test_results`, `save_prompt_chain()` |
| `0029_admin_pack_preview.sql` | lets admins read every pack prompt, drafts included |
| `0032_pack_prompt_model_scores.sql` | `haiku_score`, `sonnet_score` and `test_runs` on `pack_prompts` |
