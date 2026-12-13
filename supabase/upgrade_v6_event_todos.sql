-- ==============================================================================
-- BUTTERCUP EVENTS V6 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor (safe & idempotent)
-- Adds:
-- 1. events.todo_lists JSONB column for multiple Event To-Do Lists & tasks
-- 2. Grants & PostgREST schema cache reload
-- ==============================================================================

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS todo_lists JSONB NOT NULL DEFAULT '[]'::jsonb;

GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
