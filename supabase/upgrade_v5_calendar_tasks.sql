-- ==============================================================================
-- BUTTERCUP EVENTS V5 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor (safe & idempotent)
-- Adds:
-- 1. artists.enquiry_date column (migrates legacy booking_date as enquiry_date)
-- 2. public.calendar_tasks table for date-based calendar tasks & notes
-- 3. RLS policies & schema cache reload
-- ==============================================================================

-- 1. ARTISTS: Add enquiry_date column and copy legacy booking_date values
ALTER TABLE public.artists
  ADD COLUMN IF NOT EXISTS enquiry_date DATE;

UPDATE public.artists
SET enquiry_date = booking_date
WHERE enquiry_date IS NULL
  AND booking_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_artists_enquiry_date ON public.artists(enquiry_date);

-- 2. CALENDAR TASKS TABLE
CREATE TABLE IF NOT EXISTS public.calendar_tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_date DATE NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_calendar_tasks_date ON public.calendar_tasks(task_date);

ALTER TABLE public.calendar_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Calendar tasks viewable by authenticated users" ON public.calendar_tasks;
CREATE POLICY "Calendar tasks viewable by authenticated users"
  ON public.calendar_tasks FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Calendar tasks insertable by authenticated users" ON public.calendar_tasks;
CREATE POLICY "Calendar tasks insertable by authenticated users"
  ON public.calendar_tasks FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Calendar tasks updatable by authenticated users" ON public.calendar_tasks;
CREATE POLICY "Calendar tasks updatable by authenticated users"
  ON public.calendar_tasks FOR UPDATE
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Calendar tasks deletable by authenticated users" ON public.calendar_tasks;
CREATE POLICY "Calendar tasks deletable by authenticated users"
  ON public.calendar_tasks FOR DELETE
  TO authenticated
  USING (true);

-- 3. Reload PostgREST schema cache
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
