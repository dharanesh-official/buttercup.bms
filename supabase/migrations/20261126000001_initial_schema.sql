-- ==============================================================================
-- BUTTERCUP EVENTS BUSINESS MANAGEMENT SYSTEM - DATABASE SCHEMA & RLS
-- PostgreSQL / Supabase Schema Definition
-- ==============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. PROFILES & USER ROLES
-- ------------------------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('ADMIN', 'NORMAL_USER');

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role user_role NOT NULL DEFAULT 'NORMAL_USER',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for role lookup
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- Helper security definer function to check if current authenticated user is ADMIN
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'ADMIN'
  );
$$;

-- ------------------------------------------------------------------------------
-- 2. ARTIST CATEGORIES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT category_name_uppercase_alpha_only CHECK (name ~ '^[A-Z]+$')
);

CREATE INDEX IF NOT EXISTS idx_categories_name ON public.categories(name);

-- ------------------------------------------------------------------------------
-- 3. ARTISTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.artists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    category TEXT NOT NULL REFERENCES public.categories(name) ON UPDATE CASCADE ON DELETE RESTRICT,
    cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cost >= 0),
    city TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_artists_category ON public.artists(category);
CREATE INDEX IF NOT EXISTS idx_artists_city ON public.artists(city);
CREATE INDEX IF NOT EXISTS idx_artists_name ON public.artists(name);

-- ------------------------------------------------------------------------------
-- 4. EVENTS (Calendar and Event Management share this table)
-- ------------------------------------------------------------------------------
CREATE TYPE event_status AS ENUM ('Upcoming', 'Ongoing', 'Completed', 'Cancelled');

CREATE TABLE IF NOT EXISTS public.events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    event_date DATE NOT NULL,
    location TEXT NOT NULL,
    budget NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (budget >= 0),
    description TEXT,
    status event_status NOT NULL DEFAULT 'Upcoming',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_events_date ON public.events(event_date);
CREATE INDEX IF NOT EXISTS idx_events_status ON public.events(status);

-- ------------------------------------------------------------------------------
-- 5. EVENT SERVICES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_services (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    service_name TEXT NOT NULL,
    cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cost_price >= 0),
    selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (selling_price >= 0),
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_event_services_event ON public.event_services(event_id);

-- ------------------------------------------------------------------------------
-- 6. EVENT EXPENSES
-- ------------------------------------------------------------------------------
CREATE TYPE expense_type AS ENUM ('SERVICE_LINKED', 'CUSTOM');

CREATE TABLE IF NOT EXISTS public.event_expenses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    expense_name TEXT NOT NULL,
    expense_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (expense_amount >= 0),
    expense_date DATE NOT NULL,
    description TEXT,
    expense_type expense_type NOT NULL DEFAULT 'CUSTOM',
    service_id UUID REFERENCES public.event_services(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_event_expenses_event ON public.event_expenses(event_id);
CREATE INDEX IF NOT EXISTS idx_event_expenses_service ON public.event_expenses(service_id);

-- ------------------------------------------------------------------------------
-- 7. SELF FEEDBACK
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.self_feedback (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_self_feedback_category ON public.self_feedback(category);

-- ------------------------------------------------------------------------------
-- 8. ACTIVITY LOGS (AUDIT)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    user_email TEXT,
    action_type TEXT NOT NULL, -- 'CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT'
    module_name TEXT NOT NULL,
    record_id TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user ON public.activity_logs(user_id);

-- ------------------------------------------------------------------------------
-- 9. AUTO-UPDATE TIMESTAMP TRIGGER
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_update_profiles BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
CREATE TRIGGER trigger_update_artists BEFORE UPDATE ON public.artists FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
CREATE TRIGGER trigger_update_events BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
CREATE TRIGGER trigger_update_event_services BEFORE UPDATE ON public.event_services FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
CREATE TRIGGER trigger_update_event_expenses BEFORE UPDATE ON public.event_expenses FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
CREATE TRIGGER trigger_update_self_feedback BEFORE UPDATE ON public.self_feedback FOR EACH ROW EXECUTE PROCEDURE public.handle_updated_at();
