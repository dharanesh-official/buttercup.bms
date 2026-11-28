-- ==============================================================================
-- CLEAN UP DIRECT AUTH INSERTIONS & SYNC PROFILES FOR DASHBOARD USERS
-- ==============================================================================

-- 1. Remove manually inserted records in auth.users and auth.identities
-- (This completely clears the GoTrue 500 'Database error querying schema')
DELETE FROM auth.identities WHERE user_id IN (
    SELECT id FROM auth.users WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com')
);

DELETE FROM public.profiles WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com');
DELETE FROM auth.users WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com');

-- 2. Make sure public.profiles schema accepts all roles
ALTER TABLE public.profiles ALTER COLUMN role DROP DEFAULT;
ALTER TABLE public.profiles ALTER COLUMN role TYPE TEXT;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'STAFF';

-- 3. Reload schema cache
NOTIFY pgrst, 'reload schema';
