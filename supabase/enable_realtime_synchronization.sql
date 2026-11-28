-- ==============================================================================
-- BUTTERCUP EVENTS: REAL-TIME DATA SYNCHRONIZATION SETUP
-- Run this in your Supabase SQL Editor
-- Completely idempotent and safe: checks existence for all tables before altering
-- ==============================================================================

-- 1. Ensure BCE Finance tables exist if not created yet
CREATE TABLE IF NOT EXISTS public.bce_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('CASH_IN', 'CASH_OUT')),
    title TEXT NOT NULL,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    received_from TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.bce_finance_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.bce_finance_settings (id, opening_balance)
VALUES ('default', 0.00)
ON CONFLICT (id) DO NOTHING;

-- 2. Dynamically set REPLICA IDENTITY FULL on all existing public application tables
DO $$
DECLARE
    target_table TEXT;
    table_list TEXT[] := ARRAY[
        'events',
        'event_services',
        'event_expenses',
        'artists',
        'categories',
        'venues',
        'bce_transactions',
        'bce_finance_settings',
        'self_feedback',
        'profiles',
        'activity_logs'
    ];
BEGIN
    FOREACH target_table IN ARRAY table_list
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables 
            WHERE table_schema = 'public' AND table_name = target_table
        ) THEN
            EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', target_table);
        END IF;
    END LOOP;
END $$;

-- 3. Add existing application tables to the supabase_realtime publication
DO $$
DECLARE
    target_table TEXT;
    table_list TEXT[] := ARRAY[
        'events',
        'event_services',
        'event_expenses',
        'artists',
        'categories',
        'venues',
        'bce_transactions',
        'bce_finance_settings',
        'self_feedback',
        'profiles',
        'activity_logs'
    ];
BEGIN
    -- Create publication if not exists
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        CREATE PUBLICATION supabase_realtime;
    END IF;

    -- Add each table individually if it exists in public schema
    FOREACH target_table IN ARRAY table_list
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables 
            WHERE table_schema = 'public' AND table_name = target_table
        ) THEN
            BEGIN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', target_table);
            EXCEPTION
                WHEN duplicate_object THEN
                    -- Table is already in the publication, ignore
                    NULL;
            END;
        END IF;
    END LOOP;
END $$;

-- 4. Reload schema cache for PostgREST
NOTIFY pgrst, 'reload schema';
