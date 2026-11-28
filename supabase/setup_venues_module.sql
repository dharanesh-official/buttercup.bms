-- ==============================================================================
-- VENUE MANAGEMENT MODULE - DATABASE SCHEMA & RLS
-- Run this in your Supabase SQL Editor
-- ==============================================================================

-- 1. Create venues table
CREATE TABLE IF NOT EXISTS public.venues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    contact_person TEXT NOT NULL,
    mobile_number TEXT NOT NULL,
    capacity INT NOT NULL CHECK (capacity > 0),
    cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cost >= 0),
    area TEXT NOT NULL,
    city TEXT NOT NULL,
    description TEXT,
    photo_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indices for search performance
CREATE INDEX IF NOT EXISTS idx_venues_name ON public.venues(name);
CREATE INDEX IF NOT EXISTS idx_venues_city ON public.venues(city);
CREATE INDEX IF NOT EXISTS idx_venues_area ON public.venues(area);

-- 2. Row Level Security (RLS)
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read venues" ON public.venues;
CREATE POLICY "Authenticated users can read venues"
ON public.venues FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert venues" ON public.venues;
CREATE POLICY "Authenticated users can insert venues"
ON public.venues FOR INSERT
TO authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update venues" ON public.venues;
CREATE POLICY "Authenticated users can update venues"
ON public.venues FOR UPDATE
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated users can delete venues" ON public.venues;
CREATE POLICY "Authenticated users can delete venues"
ON public.venues FOR DELETE
TO authenticated
USING (true);

-- 3. Grants & Cache reload
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
