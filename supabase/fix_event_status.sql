-- ==============================================================================
-- FIX EVENT STATUS ENUM & COLUMN VALUES
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Add 'Not Completed' to the event_status enum if not already present
DO $$
BEGIN
    ALTER TYPE public.event_status ADD VALUE IF NOT EXISTS 'Not Completed';
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 2. Alternatively / Safely convert existing status or alter column to accept TEXT
-- to avoid future enum restrictions:
ALTER TABLE public.events ALTER COLUMN status TYPE TEXT;
ALTER TABLE public.events ALTER COLUMN status SET DEFAULT 'Not Completed';

-- Ensure all existing rows have valid status
UPDATE public.events 
SET status = 'Not Completed' 
WHERE status NOT IN ('Completed', 'Not Completed') OR status IS NULL;

-- 3. Notify schema cache reload
NOTIFY pgrst, 'reload schema';
