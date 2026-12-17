-- Lets an admin read every pack prompt, so a draft pack can be checked before
-- it's published. The website (the policy) and connected tools
-- (readable_prompts) get the same rule.
--
-- Reading only, and nothing changes for anyone else. No data is touched. The
-- demo account is never an admin; it's refused by name as well, as in 0027.

alter policy "pack_prompts_select" on public.pack_prompts
  using (
    (is_free_sample and exists (select 1 from public.packs p where p.id = pack_id and p.is_published))
    or public.can_read_pack_section(pack_id, section)
    or ((select public.is_admin()) and not (select public.is_demo_user()))
  );

-- Same as 0025 plus the admin rule. There is no session here, so it looks the
-- user up instead of calling is_admin().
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
    or public.user_can_read_pack_section(p_user_id, pp.pack_id, pp.section)
    or exists (
      select 1
      from public.profiles a
      join auth.users u on u.id = a.id
      where a.id = p_user_id
        and a.is_admin
        and u.raw_app_meta_data ->> 'is_demo' is distinct from 'true'
    );
$$;
