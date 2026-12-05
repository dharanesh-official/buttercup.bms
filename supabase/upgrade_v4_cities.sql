-- ==============================================================================
-- BUTTERCUP EVENTS V4 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor (safe & idempotent)
-- Adds:
-- 1. Dedicated public.cities table for persisting & auto-suggesting city names
-- 2. Backfills existing distinct cities from artists, venues, and events
-- 3. RLS policies & schema cache reload
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.cities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT city_name_uppercase_alpha_space_only CHECK (name ~ '^[A-Z]+( [A-Z]+)*$')
);

CREATE INDEX IF NOT EXISTS idx_cities_name ON public.cities(name);

-- Enable RLS matching categories policy
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Cities viewable by authenticated users" ON public.cities;
CREATE POLICY "Cities viewable by authenticated users"
  ON public.cities FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Cities insertable by authenticated users" ON public.cities;
CREATE POLICY "Cities insertable by authenticated users"
  ON public.cities FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Cities updatable by authenticated users" ON public.cities;
CREATE POLICY "Cities updatable by authenticated users"
  ON public.cities FOR UPDATE
  TO authenticated
  USING (true);

-- Backfill normalized uppercase cities from artists, venues, and events
INSERT INTO public.cities (name)
SELECT DISTINCT normalized_name
FROM (
  SELECT trim(regexp_replace(regexp_replace(upper(city), '[^A-Z ]', '', 'g'), '\s+', ' ', 'g')) AS normalized_name
  FROM public.artists
  WHERE city IS NOT NULL AND trim(city) <> ''
  UNION
  SELECT trim(regexp_replace(regexp_replace(upper(city), '[^A-Z ]', '', 'g'), '\s+', ' ', 'g')) AS normalized_name
  FROM public.venues
  WHERE city IS NOT NULL AND trim(city) <> ''
  UNION
  SELECT trim(regexp_replace(regexp_replace(upper(city), '[^A-Z ]', '', 'g'), '\s+', ' ', 'g')) AS normalized_name
  FROM public.events
  WHERE city IS NOT NULL AND trim(city) <> ''
) combined
WHERE normalized_name <> ''
  AND normalized_name ~ '^[A-Z]+( [A-Z]+)*$'
ON CONFLICT (name) DO NOTHING;

-- Grant privileges & reload PostgREST schema cache
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
