-- ==============================================================================
-- CLEAN RESET OF THE CORRUPTED USER RECORD
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Temporarily disable foreign key constraints to allow clean deletion
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;

-- 2. Delete from public.profiles
DELETE FROM public.profiles WHERE email = 'buttercup.bms@gmail.com' OR id = '00000000-0000-0000-0000-000000000001';

-- 3. Delete from auth.identities & auth.users cleanly
DELETE FROM auth.identities WHERE user_id = '00000000-0000-0000-0000-000000000001';
DELETE FROM auth.users WHERE email = 'buttercup.bms@gmail.com' OR id = '00000000-0000-0000-0000-000000000001';

-- 4. Re-add foreign key constraint with cascade
ALTER TABLE public.profiles 
  ADD CONSTRAINT profiles_id_fkey 
  FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
