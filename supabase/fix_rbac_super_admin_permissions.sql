-- ==============================================================================
-- COMPREHENSIVE FIX: SUPER ADMIN RBAC, AUDIT LOG IMMUTABILITY & USER DELETION
-- Run this entire script in your Supabase SQL Editor
--
-- This script fixes:
-- 1. User deletion not removing the profile:
--    - Drops trg_protect_super_admin_account trigger which was silently canceling profile deletes.
--    - Updates admin_delete_user to delete by BOTH user_id and email from public.profiles and auth.users.
--    - Directly cleans up the deleted buttercup.bsm@gmail.com record.
-- 2. "Could not choose the best candidate function between: public.admin_create_user(...)"
--    - Drops only obsolete admin_create_user(..., public.user_role) signature.
-- 3. "Audit logs are immutable and cannot be updated or deleted."
--    - Drops cascading foreign key constraint from public.activity_logs referencing auth.users.
-- 4. Super Admin full management access and protection.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. DROP CONFLICTING / SILENT-CANCEL TRIGGERS ON PROFILES
-- (admin_delete_user already protects Super Admin directly in SQL)
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_protect_super_admin_account ON public.profiles;
DROP FUNCTION IF EXISTS public.admin_create_user(text, text, text, public.user_role);

-- ------------------------------------------------------------------------------
-- 2. REMOVE CASCADE DELETE CONSTRAINT FROM AUDIT LOGS
-- Audit logs MUST be permanent and immutable. Deleting an account must NOT delete
-- historical audit logs or trigger the anti-tampering trigger.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN (
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.activity_logs'::regclass
          AND contype = 'f'
    ) LOOP
        EXECUTE 'ALTER TABLE public.activity_logs DROP CONSTRAINT ' || quote_ident(r.conname);
    END LOOP;
END $$;

ALTER TABLE public.activity_logs ALTER COLUMN user_id DROP NOT NULL;

-- ------------------------------------------------------------------------------
-- 3. PROFILES SCHEMA & IMMEDIATE CLEANUP OF DELETED OPERATOR
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles ALTER COLUMN role DROP DEFAULT;
ALTER TABLE public.profiles ALTER COLUMN role TYPE TEXT;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'STAFF';

-- Clean up buttercup.bsm@gmail.com (which was requested for deletion)
DELETE FROM public.profiles WHERE LOWER(email) = 'buttercup.bsm@gmail.com';
DELETE FROM auth.identities WHERE user_id IN (SELECT id FROM auth.users WHERE LOWER(email) = 'buttercup.bsm@gmail.com');
DELETE FROM auth.users WHERE LOWER(email) = 'buttercup.bsm@gmail.com';

-- Ensure info.dheerandharanesh@gmail.com is linked and assigned SUPER_ADMIN
INSERT INTO public.profiles (id, email, full_name, role)
SELECT u.id, u.email, COALESCE(u.raw_user_meta_data->>'full_name', 'Super Administrator'), 'SUPER_ADMIN'
FROM auth.users u
WHERE LOWER(u.email) = 'info.dheerandharanesh@gmail.com'
ON CONFLICT (id) DO UPDATE
SET role = 'SUPER_ADMIN',
    email = EXCLUDED.email;

UPDATE public.profiles
SET role = 'SUPER_ADMIN'
WHERE LOWER(email) = 'info.dheerandharanesh@gmail.com';

-- ------------------------------------------------------------------------------
-- 4. REPLACE SECURITY CHECK FUNCTIONS IN-PLACE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF LOWER(COALESCE(auth.jwt()->>'email', '')) = 'info.dheerandharanesh@gmail.com' THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'SUPER_ADMIN'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF LOWER(COALESCE(auth.jwt()->>'email', '')) = 'info.dheerandharanesh@gmail.com' THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('ADMIN', 'SUPER_ADMIN')
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. SECURE SERVER-SIDE USER CREATION RPC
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
    IF caller_role = 'ADMIN' AND target_role != 'STAFF' THEN
        RAISE EXCEPTION 'Access Denied: Administrators can only provision Staff accounts. Only Super Admin can provision Admin accounts.';
    END IF;

    IF target_role NOT IN ('ADMIN', 'STAFF') THEN
        RAISE EXCEPTION 'Invalid user role specified: must be ADMIN or STAFF.';
    END IF;

    -- 4. Check for duplicate email
    IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = clean_email) OR
       EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(email) = clean_email) THEN
        RAISE EXCEPTION 'A user with email % already exists.', clean_email;
    END IF;

    -- 5. Generate UUID
    new_user_id := gen_random_uuid();

    -- 6. Insert into auth.users with crypt encrypted password and empty string token defaults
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

    -- 7. Insert identity record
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
    );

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
-- 6. SECURE SERVER-SIDE USER DELETION RPC (DELETES BOTH BY ID AND EMAIL)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    caller_role TEXT;
    target_role TEXT;
    target_email TEXT;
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
    END IF;

    IF caller_role IS NULL OR caller_role NOT IN ('SUPER_ADMIN', 'ADMIN') THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can delete users.';
    END IF;

    -- 2. Prevent Self-Deletion
    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Security Violation: Cannot delete your own administrative account.';
    END IF;

    -- 3. Get target details from profiles or auth.users
    SELECT role, email INTO target_role, target_email FROM public.profiles WHERE id = target_user_id;

    IF target_email IS NULL THEN
        SELECT email INTO target_email FROM auth.users WHERE id = target_user_id;
    END IF;

    IF target_email IS NULL THEN
        RAISE EXCEPTION 'User account not found.';
    END IF;

    -- 4. Primary Super Admin Protection:
    IF LOWER(target_email) = 'info.dheerandharanesh@gmail.com' OR target_role = 'SUPER_ADMIN' THEN
        RAISE EXCEPTION 'Security Protection: The primary Super Admin account cannot be deleted.';
    END IF;

    -- 5. Role-Based Deletion Constraints:
    IF caller_role = 'ADMIN' AND target_role != 'STAFF' AND target_role != 'NORMAL_USER' THEN
        RAISE EXCEPTION 'Access Denied: Administrators can only manage and delete Staff accounts.';
    END IF;

    -- 6. Thorough deletion from profiles, identities, and auth.users
    -- Deletes matching by BOTH id and email so orphaned records cannot remain
    DELETE FROM public.profiles 
    WHERE id = target_user_id OR LOWER(email) = LOWER(target_email);

    DELETE FROM auth.identities 
    WHERE user_id = target_user_id 
       OR user_id IN (SELECT id FROM auth.users WHERE LOWER(email) = LOWER(target_email));

    DELETE FROM auth.users 
    WHERE id = target_user_id OR LOWER(email) = LOWER(target_email);

    -- 7. Log activity into audit trail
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
        'DELETE',
        'USER_MANAGEMENT',
        target_user_id::text,
        json_build_object('deleted_user_email', target_email, 'role', target_role)
    );

    RETURN json_build_object('success', true, 'deleted_user_id', target_user_id);
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. RLS POLICIES FOR PROFILES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow authenticated users to read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles read policy" ON public.profiles;

CREATE POLICY "Profiles read policy"
ON public.profiles FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR (public.is_admin() AND role != 'SUPER_ADMIN')
    OR auth.uid() = id
);

DROP POLICY IF EXISTS "Allow admin to insert profiles" ON public.profiles;
CREATE POLICY "Allow admin to insert profiles"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow admin or owner to update profile" ON public.profiles;
CREATE POLICY "Allow admin or owner to update profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (public.is_admin() OR auth.uid() = id)
WITH CHECK (public.is_admin() OR auth.uid() = id);

DROP POLICY IF EXISTS "Allow only admin to delete profile" ON public.profiles;
CREATE POLICY "Allow only admin to delete profile"
ON public.profiles FOR DELETE
TO authenticated
USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 8. PERMISSIONS & SCHEMA RELOAD
-- ------------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_user(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated, service_role;
GRANT ALL ON TABLE public.profiles TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
