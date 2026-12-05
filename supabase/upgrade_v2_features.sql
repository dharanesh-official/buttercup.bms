-- ==============================================================================
-- BUTTERCUP EVENTS V2 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor
-- Safely adds support for:
-- 1. Multiple labeled phone numbers on Venues & Artists
-- 2. Optional Area / Landmark on Venues & Events
-- 3. Event Types (CORPORATE / TICKETED), optional customer/budget for Ticketed Events
-- 4. Event Self-Feedback column
-- ==============================================================================

-- 1. VENUES: Add contacts JSONB & make area optional
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS contacts JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.venues
  ALTER COLUMN area DROP NOT NULL;

UPDATE public.venues
SET contacts = jsonb_build_array(
  jsonb_build_object(
    'name', COALESCE(NULLIF(contact_person, ''), 'Primary'),
    'phone', mobile_number
  )
)
WHERE (contacts IS NULL OR jsonb_array_length(contacts) = 0)
  AND mobile_number IS NOT NULL
  AND mobile_number <> '';

-- 2. ARTISTS: Add contacts JSONB
ALTER TABLE public.artists
  ADD COLUMN IF NOT EXISTS contacts JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.artists
SET contacts = jsonb_build_array(
  jsonb_build_object(
    'name', 'Primary',
    'phone', phone
  )
)
WHERE (contacts IS NULL OR jsonb_array_length(contacts) = 0)
  AND phone IS NOT NULL
  AND phone <> '';

-- 3. EVENTS: Add event_type & self_feedback, make customer/location/budget flexible
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'CORPORATE';

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS self_feedback TEXT;

ALTER TABLE public.events
  ALTER COLUMN customer_name DROP NOT NULL;

ALTER TABLE public.events
  ALTER COLUMN customer_phone DROP NOT NULL;

ALTER TABLE public.events
  ALTER COLUMN location DROP NOT NULL;

ALTER TABLE public.events
  ALTER COLUMN budget SET DEFAULT 0.00;

-- 4. Permissions & PostgREST Schema Reload
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
