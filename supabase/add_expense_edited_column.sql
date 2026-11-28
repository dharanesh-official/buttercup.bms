-- ==============================================================================
-- ADD IS_EDITED COLUMN TO EVENT_EXPENSES TABLE & ENSURE PROPER TYPES
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Add is_edited column to event_expenses table if not present
ALTER TABLE public.event_expenses ADD COLUMN IF NOT EXISTS is_edited BOOLEAN DEFAULT FALSE;

-- 2. Grant permissions
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- 3. Notify schema cache reload
NOTIFY pgrst, 'reload schema';

