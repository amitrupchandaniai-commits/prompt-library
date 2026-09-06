create table public.gallery_prompts (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  title text not null,
  description text,
  prompt_text text not null,
  tags text[] not null default '{}',
  use_case text,
  difficulty text check (difficulty in ('beginner', 'intermediate', 'advanced')),
  instructions text,
  notes text,
  example_input text,
  example_output text,
  created_at timestamptz not null default now()
);

create index gallery_prompts_category_id_idx on public.gallery_prompts (category_id);

alter table public.gallery_prompts enable row level security;

-- Same pattern as categories (0005_rls_policies.sql): open to read, no write
-- policy for authenticated at all. Writes only ever happen via the
-- service-role seeding script (scripts/seed-gallery-prompts.mjs), which
-- bypasses RLS entirely — there is no client-side path to write this table.
create policy "gallery_prompts_select_authenticated" on public.gallery_prompts
  for select to authenticated using (true);

alter table public.prompts
  add column gallery_prompt_id uuid references public.gallery_prompts (id) on delete set null;

create index prompts_gallery_prompt_id_idx on public.prompts (gallery_prompt_id);

alter table public.prompt_versions drop constraint prompt_versions_change_source_check;

alter table public.prompt_versions add constraint prompt_versions_change_source_check
  check (change_source in ('original', 'user_edit', 'ai_improved', 'ai_tested', 'restored', 'gallery'));
