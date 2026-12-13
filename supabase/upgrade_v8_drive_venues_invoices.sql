-- ==============================================================================
-- BUTTERCUP EVENTS V8 UPGRADE MIGRATION
-- Google Drive Integrated Venue Photos & Invoice Management (Private & Audited)
-- Run this once in your Supabase SQL Editor
-- ==============================================================================

-- 1. Add Google Drive subfolder reference to existing venues table
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS drive_folder_id TEXT;

-- 2. Private Google Drive Root Folder Registry (Backend / Super Admin managed)
CREATE TABLE IF NOT EXISTS public.drive_app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.drive_app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super Admin reads drive settings" ON public.drive_app_settings;
CREATE POLICY "Super Admin reads drive settings"
ON public.drive_app_settings FOR SELECT
TO authenticated
USING (public.is_super_admin());

-- 3. Venue Photos Table (Supports multiple photos & custom aspect ratios per venue)
CREATE TABLE IF NOT EXISTS public.venue_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  original_name TEXT,
  drive_file_id TEXT NOT NULL UNIQUE,
  drive_folder_id TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  width INT,
  height INT,
  idempotency_key TEXT,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_by_email TEXT,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_venue_photos_venue_id ON public.venue_photos(venue_id);
CREATE INDEX IF NOT EXISTS idx_venue_photos_deleted_at ON public.venue_photos(deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_venue_photos_idempotency
  ON public.venue_photos(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.venue_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users read active venue photos or admins read all" ON public.venue_photos;
CREATE POLICY "Authenticated users read active venue photos or admins read all"
ON public.venue_photos FOR SELECT
TO authenticated
USING (deleted_at IS NULL OR public.is_admin());

DROP POLICY IF EXISTS "Authenticated users insert own venue photos" ON public.venue_photos;
CREATE POLICY "Authenticated users insert own venue photos"
ON public.venue_photos FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND (uploaded_by IS NULL OR uploaded_by = auth.uid()));

DROP POLICY IF EXISTS "Admins manage venue photos" ON public.venue_photos;
CREATE POLICY "Admins manage venue photos"
ON public.venue_photos FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins delete venue photos" ON public.venue_photos;
CREATE POLICY "Admins delete venue photos"
ON public.venue_photos FOR DELETE
TO authenticated
USING (public.is_admin());

-- 4. Invoices Table (Admin & Super Admin Only)
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  invoice_year INT NOT NULL CHECK (invoice_year >= 2000 AND invoice_year <= 2100),
  file_name TEXT NOT NULL,
  original_name TEXT,
  drive_file_id TEXT NOT NULL UNIQUE,
  drive_folder_id TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  notes TEXT,
  idempotency_key TEXT,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_by_email TEXT,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_invoices_year ON public.invoices(invoice_year DESC, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_title ON public.invoices(title);
CREATE INDEX IF NOT EXISTS idx_invoices_deleted_at ON public.invoices(deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_idempotency
  ON public.invoices(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and Super Admins read invoices" ON public.invoices;
CREATE POLICY "Admins and Super Admins read invoices"
ON public.invoices FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "Admins and Super Admins insert invoices" ON public.invoices;
CREATE POLICY "Admins and Super Admins insert invoices"
ON public.invoices FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins and Super Admins update invoices" ON public.invoices;
CREATE POLICY "Admins and Super Admins update invoices"
ON public.invoices FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins and Super Admins delete invoices" ON public.invoices;
CREATE POLICY "Admins and Super Admins delete invoices"
ON public.invoices FOR DELETE
TO authenticated
USING (public.is_admin());

-- 5. Grants & Schema Reload
GRANT ALL ON TABLE public.venue_photos TO authenticated, service_role;
GRANT ALL ON TABLE public.invoices TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.drive_app_settings TO service_role;
GRANT SELECT ON TABLE public.drive_app_settings TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
