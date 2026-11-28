-- ==============================================================================
-- BUTTERCUP EVENTS: PERMANENT FIX FOR "Database error querying schema" (GoTrue 500)
-- 
-- Root Cause:
-- Supabase GoTrue Auth engine (written in Go) expects string columns in auth.users
-- (confirmation_token, recovery_token, email_change, phone_change, etc.) to be
-- empty strings ('') instead of NULL. Direct SQL inserts without these fields cause
-- Go's sql scanner to fail with "converting NULL to string is unsupported",
-- throwing "500: Database error querying schema" on login.
--
-- Run this complete script in your Supabase SQL Editor.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ------------------------------------------------------------------------------
-- 1. FIX ALL EXISTING USERS IN auth.users (IMMEDIATELY REPAIRS buttercup.bms@gmail.com)
-- ------------------------------------------------------------------------------
UPDATE auth.users
SET 
    confirmation_token          = COALESCE(confirmation_token, ''),
    recovery_token              = COALESCE(recovery_token, ''),
    email_change                = COALESCE(email_change, ''),
    email_change_token_new      = COALESCE(email_change_token_new, ''),
    email_change_token_current  = COALESCE(email_change_token_current, ''),
    phone_change                = COALESCE(phone_change, ''),
    phone_change_token          = COALESCE(phone_change_token, ''),
    reauthentication_token      = COALESCE(reauthentication_token, ''),
    email_confirmed_at          = COALESCE(email_confirmed_at, now()),
    phone                       = COALESCE(phone, NULL),
    is_sso_user                 = COALESCE(is_sso_user, false)
WHERE 
    confirmation_token IS NULL
    OR recovery_token IS NULL
    OR email_change IS NULL
    OR email_change_token_new IS NULL
    OR email_change_token_current IS NULL
    OR phone_change IS NULL
    OR phone_change_token IS NULL
    OR reauthentication_token IS NULL
    OR email_confirmed_at IS NULL;

-- ------------------------------------------------------------------------------
-- 2. ENSURE ALL USERS HAVE MATCHING auth.identities ROWS
-- ------------------------------------------------------------------------------
INSERT INTO auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
)
SELECT
    gen_random_uuid(),
    u.id,
    json_build_object('sub', u.id::text, 'email', u.email)::jsonb,
    'email',
    u.id::text,
    now(),
    now(),
    now()
FROM auth.users u
WHERE NOT EXISTS (
    SELECT 1 FROM auth.identities i 
    WHERE i.user_id = u.id AND i.provider = 'email'
);

-- Ensure buttercup.bms@gmail.com password is valid if needed
UPDATE auth.users
SET encrypted_password = extensions.crypt('Lakshmiya@1414', extensions.gen_salt('bf')),
    email_confirmed_at = now(),
    updated_at = now()
WHERE LOWER(email) = 'buttercup.bms@gmail.com';

-- ------------------------------------------------------------------------------
-- 3. UPDATE admin_create_user TO PERMANENTLY POPULATE ALL STRING DEFAULTS
-- Works identically for both ADMIN and STAFF creations!
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_user(
    new_email TEXT,
    new_password TEXT,
    new_full_name TEXT,
    new_role TEXT DEFAULT 'STAFF'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    caller_role TEXT;
    target_role TEXT;
    new_user_id UUID;
    clean_email TEXT;
BEGIN
    -- 1. Check Caller Authorization
    SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();

    IF (caller_role IS NULL OR caller_role != 'SUPER_ADMIN') AND (
        LOWER(COALESCE(auth.jwt()->>'email', '')) = 'info.dheerandharanesh@gmail.com'
        OR EXISTS (
            SELECT 1 FROM auth.users
            WHERE id = auth.uid() AND LOWER(email) = 'info.dheerandharanesh@gmail.com'
        )
    ) THEN
        caller_role := 'SUPER_ADMIN';
        INSERT INTO public.profiles (id, email, full_name, role)
        VALUES (auth.uid(), 'info.dheerandharanesh@gmail.com', 'Super Administrator', 'SUPER_ADMIN')
        ON CONFLICT (id) DO UPDATE SET role = 'SUPER_ADMIN';
    END IF;

    IF caller_role IS NULL OR caller_role NOT IN ('SUPER_ADMIN', 'ADMIN') THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can create users.';
    END IF;

    -- 2. Normalize inputs
    clean_email := LOWER(TRIM(new_email));
    target_role := UPPER(TRIM(new_role));
    IF target_role = 'NORMAL_USER' THEN
        target_role := 'STAFF';
    END IF;

    -- 3. Role-Based Creation Constraints:
    -- Admin can only provision Staff accounts; Super Admin can provision Admin or Staff
    IF caller_role = 'ADMIN' AND target_role != 'STAFF' THEN
        RAISE EXCEPTION 'Access Denied: Administrators can only provision Staff accounts. Only Super Admin can provision Admin accounts.';
    END IF;

    IF target_role NOT IN ('ADMIN', 'STAFF') THEN
        RAISE EXCEPTION 'Invalid user role specified: must be ADMIN or STAFF.';
    END IF;

    -- 4. Check for duplicate email across both auth.users and profiles
    IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = clean_email) OR
       EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(email) = clean_email) THEN
        RAISE EXCEPTION 'A user with email % already exists.', clean_email;
    END IF;

    -- 5. Generate UUID
    new_user_id := gen_random_uuid();

    -- 6. Insert into auth.users with ALL required GoTrue token strings initialized to empty ''
    -- This prevents the "Database error querying schema" 500 error permanently!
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
        confirmation_token,
        recovery_token,
        email_change,
        email_change_token_new,
        email_change_token_current,
        phone_change,
        phone_change_token,
        reauthentication_token,
        created_at,
        updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        new_user_id,
        'authenticated',
        'authenticated',
        clean_email,
        extensions.crypt(new_password, extensions.gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        json_build_object('full_name', new_full_name)::jsonb,
        false,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        now(),
        now()
    );

    -- 7. Insert identity record with unique UUID and matching provider_id
    INSERT INTO auth.identities (
        id,
        user_id,
        identity_data,
        provider,
        provider_id,
        last_sign_in_at,
        created_at,
        updated_at
    ) VALUES (
        gen_random_uuid(),
        new_user_id,
        json_build_object('sub', new_user_id::text, 'email', clean_email)::jsonb,
        'email',
        new_user_id::text,
        now(),
        now(),
        now()
    );

    -- 8. Insert into public.profiles
    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        role,
        created_at,
        updated_at
    ) VALUES (
        new_user_id,
        clean_email,
        new_full_name,
        target_role,
        now(),
        now()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        role = EXCLUDED.role,
        updated_at = now();

    -- 9. Log activity into audit trail
    INSERT INTO public.activity_logs (
        user_id,
        user_email,
        action_type,
        module_name,
        record_id,
        details
    ) VALUES (
        auth.uid(),
        COALESCE((SELECT email FROM public.profiles WHERE id = auth.uid()), auth.jwt()->>'email'),
        'CREATE',
        'USER_MANAGEMENT',
        new_user_id::text,
        json_build_object('created_user_email', clean_email, 'role', target_role, 'full_name', new_full_name)
    );

    RETURN json_build_object('success', true, 'user_id', new_user_id);
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. GRANT PERMISSIONS & RELOAD SCHEMA CACHE
-- ------------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.admin_create_user(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
