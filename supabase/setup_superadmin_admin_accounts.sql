-- ==============================================================================
-- BUTTERCUP EVENTS: CONFIGURE SUPER ADMIN AND ADMIN CREDENTIALS
-- Super Admin: info.dheerandharanesh@gmail.com / #Dheeran@2006
-- Admin:       buttercup.bsm@gmail.com / Lakshmiya@1414
-- Run this in your Supabase SQL Editor
-- ==============================================================================

-- 1. Ensure pgcrypto extension is active
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. Convert role column from strict enum to TEXT so SUPER_ADMIN and STAFF are supported
ALTER TABLE public.profiles ALTER COLUMN role DROP DEFAULT;
ALTER TABLE public.profiles ALTER COLUMN role TYPE TEXT;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'STAFF';

-- 3. Clean up any existing records for these emails
DELETE FROM auth.identities WHERE user_id IN (
    SELECT id FROM auth.users WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com', 'buttercup.bms@gmail.com')
);

DELETE FROM public.profiles WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com', 'buttercup.bms@gmail.com');
DELETE FROM auth.users WHERE email IN ('info.dheerandharanesh@gmail.com', 'buttercup.bsm@gmail.com', 'buttercup.bms@gmail.com');

-- 4. Provision Super Admin and Admin Accounts
DO $$
DECLARE
    super_admin_id UUID := gen_random_uuid();
    admin_id UUID := gen_random_uuid();
BEGIN
    -- Super Admin: info.dheerandharanesh@gmail.com
    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        super_admin_id, 'authenticated', 'authenticated', 'info.dheerandharanesh@gmail.com',
        extensions.crypt('#Dheeran@2006', extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb,
        '{"full_name":"Super Administrator"}'::jsonb, false, now(), now()
    );

    INSERT INTO auth.identities (
        id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) VALUES (
        super_admin_id, super_admin_id,
        json_build_object('sub', super_admin_id::text, 'email', 'info.dheerandharanesh@gmail.com')::jsonb,
        'email', super_admin_id::text, now(), now(), now()
    );

    INSERT INTO public.profiles (id, email, full_name, role, created_at, updated_at)
    VALUES (super_admin_id, 'info.dheerandharanesh@gmail.com', 'Super Administrator', 'SUPER_ADMIN', now(), now());

    -- Admin: buttercup.bsm@gmail.com
    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        admin_id, 'authenticated', 'authenticated', 'buttercup.bsm@gmail.com',
        extensions.crypt('Lakshmiya@1414', extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb,
        '{"full_name":"Admin Operator"}'::jsonb, false, now(), now()
    );

    INSERT INTO auth.identities (
        id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) VALUES (
        admin_id, admin_id,
        json_build_object('sub', admin_id::text, 'email', 'buttercup.bsm@gmail.com')::jsonb,
        'email', admin_id::text, now(), now(), now()
    );

    INSERT INTO public.profiles (id, email, full_name, role, created_at, updated_at)
    VALUES (admin_id, 'buttercup.bsm@gmail.com', 'Admin Operator', 'ADMIN', now(), now());

END $$;

NOTIFY pgrst, 'reload schema';
