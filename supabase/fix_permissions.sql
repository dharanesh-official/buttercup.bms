-- ==============================================================================
-- ADD MISSING EVENT COLUMNS AND FIX PERMISSIONS
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Ensure events table has event_start_date and event_end_date columns
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS event_start_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS event_end_date DATE DEFAULT CURRENT_DATE;

-- Populate existing events if they only had event_date
UPDATE public.events 
SET event_start_date = COALESCE(event_start_date, event_date),
    event_end_date = COALESCE(event_end_date, event_date)
WHERE event_start_date IS NULL OR event_end_date IS NULL;

-- 2. Add booking_date column to artists table if not already added
ALTER TABLE public.artists ADD COLUMN IF NOT EXISTS booking_date DATE DEFAULT CURRENT_DATE;

-- 3. Grant schema permissions to authenticated & anon roles
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated;

-- 4. Notify PostgREST to reload schema cache
NOTIFY pgrst, 'reload schema';

-- 5. Fix event status enum to allow 'Not Completed'
ALTER TABLE public.events ALTER COLUMN status TYPE TEXT;
ALTER TABLE public.events ALTER COLUMN status SET DEFAULT 'Not Completed';

UPDATE public.events 
SET status = 'Not Completed' 
WHERE status NOT IN ('Completed', 'Not Completed') OR status IS NULL;
