-- ==============================================================================
-- BCE FINANCE MODULE - DATABASE SCHEMA & RLS
-- Run this in your Supabase SQL Editor
-- Tracks general business income and expenses separately from event expenses
-- Calculates consolidated current cash in hand for Buttercup Events
-- ==============================================================================

-- 1. Create bce_transactions table for general business income & expenses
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

-- Indices for reporting & date filtering performance
CREATE INDEX IF NOT EXISTS idx_bce_transactions_type ON public.bce_transactions(type);
CREATE INDEX IF NOT EXISTS idx_bce_transactions_date ON public.bce_transactions(transaction_date);

-- 2. Create bce_finance_settings table for initial opening balance configuration
CREATE TABLE IF NOT EXISTS public.bce_finance_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Insert default opening balance row if not exists
INSERT INTO public.bce_finance_settings (id, opening_balance)
VALUES ('default', 0.00)
ON CONFLICT (id) DO NOTHING;

-- 3. Row Level Security (RLS)
ALTER TABLE public.bce_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bce_finance_settings ENABLE ROW LEVEL SECURITY;

-- Policies for bce_transactions
DROP POLICY IF EXISTS "Authenticated users can read bce_transactions" ON public.bce_transactions;
CREATE POLICY "Authenticated users can read bce_transactions"
ON public.bce_transactions FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert bce_transactions" ON public.bce_transactions;
CREATE POLICY "Authenticated users can insert bce_transactions"
ON public.bce_transactions FOR INSERT
TO authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update bce_transactions" ON public.bce_transactions;
CREATE POLICY "Authenticated users can update bce_transactions"
ON public.bce_transactions FOR UPDATE
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated users can delete bce_transactions" ON public.bce_transactions;
CREATE POLICY "Authenticated users can delete bce_transactions"
ON public.bce_transactions FOR DELETE
TO authenticated
USING (true);

-- Policies for bce_finance_settings
DROP POLICY IF EXISTS "Authenticated users can read bce_finance_settings" ON public.bce_finance_settings;
CREATE POLICY "Authenticated users can read bce_finance_settings"
ON public.bce_finance_settings FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Authenticated users can update bce_finance_settings" ON public.bce_finance_settings;
CREATE POLICY "Authenticated users can update bce_finance_settings"
ON public.bce_finance_settings FOR ALL
TO authenticated
USING (true);

-- 4. Grants & Reload schema cache
GRANT ALL ON TABLE public.bce_transactions TO anon, authenticated;
GRANT ALL ON TABLE public.bce_finance_settings TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
