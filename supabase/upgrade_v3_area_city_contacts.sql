-- ==============================================================================
-- BUTTERCUP EVENTS V3 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor (safe & idempotent)
-- Adds:
-- 1. Separate optional Area & mandatory City fields across Artists & Events
-- 2. Multiple labeled customer phone numbers (customer_contacts) on Events
-- ==============================================================================

-- 1. ARTISTS: Add optional area column
ALTER TABLE public.artists
  ADD COLUMN IF NOT EXISTS area TEXT;

-- 2. EVENTS: Add area (optional), city (mandatory in app), and customer_contacts JSONB
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS area TEXT;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS city TEXT;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS customer_contacts JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Backfill city from legacy location column for existing events
UPDATE public.events
SET city = location
WHERE (city IS NULL OR city = '')
  AND location IS NOT NULL
  AND location <> '';

-- Backfill customer_contacts from legacy customer_phone column
UPDATE public.events
SET customer_contacts = jsonb_build_array(
  jsonb_build_object(
    'name', 'Primary',
    'phone', customer_phone
  )
)
WHERE (customer_contacts IS NULL OR jsonb_array_length(customer_contacts) = 0)
  AND customer_phone IS NOT NULL
  AND customer_phone <> '';

-- 3. Reload schema cache
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
