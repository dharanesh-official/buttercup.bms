-- ==============================================================================
-- BUTTERCUP EVENTS V7 UPGRADE MIGRATION
-- Run this in your Supabase SQL Editor (safe & idempotent)
-- Adds:
-- 1. events.payment_status TEXT ('Pending' | 'Completed', default 'Pending')
-- 2. bce_transactions.account_type TEXT ('BANK' | 'CASH', default 'CASH')
-- 3. bce_finance_settings.opening_bank_balance & opening_cash_balance columns
-- 4. Grants & PostgREST schema cache reload
-- ==============================================================================

-- 1. Event Payment Status
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'Pending'
  CHECK (payment_status IN ('Pending', 'Completed'));

-- Preserve Completed consistency for historical completed events
UPDATE public.events
SET payment_status = 'Completed'
WHERE status = 'Completed' AND payment_status = 'Pending';

-- 2. BCE Finance Bank / Cash Transaction Separation
ALTER TABLE public.bce_transactions
  ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'CASH'
  CHECK (account_type IN ('BANK', 'CASH'));

CREATE INDEX IF NOT EXISTS idx_bce_transactions_account_type
  ON public.bce_transactions(account_type);

-- 3. BCE Opening Bank Balance & Opening Cash Balance
ALTER TABLE public.bce_finance_settings
  ADD COLUMN IF NOT EXISTS opening_bank_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS opening_cash_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

UPDATE public.bce_finance_settings
SET opening_cash_balance = COALESCE(opening_balance, 0.00)
WHERE id = 'default' AND opening_cash_balance = 0.00 AND COALESCE(opening_balance, 0.00) <> 0.00;

GRANT ALL ON TABLE public.events TO anon, authenticated;
GRANT ALL ON TABLE public.bce_transactions TO anon, authenticated;
GRANT ALL ON TABLE public.bce_finance_settings TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
