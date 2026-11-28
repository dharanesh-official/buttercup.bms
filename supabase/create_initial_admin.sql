-- ==============================================================================
-- CLEAN INITIAL ADMIN SETUP SCRIPT
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Ensure pgcrypto extension is active in extensions schema
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $$
DECLARE
    admin_id UUID := '00000000-0000-0000-0000-000000000001';
    admin_email TEXT := 'buttercup.bms@gmail.com';
    admin_pass TEXT := 'Lakshmiya@1414';
    admin_name TEXT := 'Admin Operator';
BEGIN
    -- Delete existing auth user with this email or id if partially created to avoid conflicts
    DELETE FROM auth.users WHERE email = admin_email OR id = admin_id;

    -- Insert properly into auth.users using extensions.crypt
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        is_super_admin,
        created_at,
        updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        admin_id,
        'authenticated',
        'authenticated',
        admin_email,
        extensions.crypt(admin_pass, extensions.gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}',
        json_build_object('full_name', admin_name),
        false,
        now(),
        now()
    );

    -- Insert/Update in public.profiles
    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        role
    ) VALUES (
        admin_id,
        admin_email,
        admin_name,
        'ADMIN'
    )
    ON CONFLICT (id) DO UPDATE SET 
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        role = 'ADMIN';

    RAISE NOTICE 'Success! Admin user % ready to sign in.', admin_email;
END $$;
