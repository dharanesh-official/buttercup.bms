-- ==============================================================================
-- SYNC ROLES TO PROFILES AFTER CREATING USERS IN SUPABASE DASHBOARD
-- Run this AFTER creating the 2 users in Authentication -> Add user
-- ==============================================================================

-- Super Admin Profile Sync
INSERT INTO public.profiles (id, email, full_name, role)
SELECT id, email, 'Super Administrator', 'SUPER_ADMIN'
FROM auth.users
WHERE email = 'info.dheerandharanesh@gmail.com'
ON CONFLICT (id) DO UPDATE 
SET role = 'SUPER_ADMIN', full_name = 'Super Administrator';

-- Admin Profile Sync
INSERT INTO public.profiles (id, email, full_name, role)
SELECT id, email, 'Admin Operator', 'ADMIN'
FROM auth.users
WHERE email = 'buttercup.bsm@gmail.com'
ON CONFLICT (id) DO UPDATE 
SET role = 'ADMIN', full_name = 'Admin Operator';

NOTIFY pgrst, 'reload schema';
