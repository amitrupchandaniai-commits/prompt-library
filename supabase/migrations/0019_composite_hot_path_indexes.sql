-- Backs three hot query paths that previously relied on separate
-- single-column indexes: the library list (user_id + is_archived filter,
-- created_at sort), the activity feed (user_id filter, created_at sort),
-- and the cost dashboard (same shape as activity).
create index prompts_user_archived_created_idx on public.prompts (user_id, is_archived, created_at desc);
create index audit_log_user_created_idx on public.audit_log (user_id, created_at desc);
create index ai_usage_log_user_created_idx on public.ai_usage_log (user_id, created_at desc);
