-- ==============================================================================
-- BUTTERCUP EVENTS: SECURE THREE-TIER ROLE-BASED ACCESS CONTROL (RBAC)
-- Super Admin, Admin, and Staff
-- Run this whole script once in your Supabase SQL Editor
-- ==============================================================================

-- 1. Extend user_role enum if not already done, or alter column to TEXT
DO $$
BEGIN
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
    ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'STAFF';
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.profiles ALTER COLUMN role TYPE TEXT;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'STAFF';

-- Ensure existing roles map cleanly
UPDATE public.profiles SET role = 'SUPER_ADMIN' WHERE email = 'buttercup.bms@gmail.com';
UPDATE public.profiles SET role = 'STAFF' WHERE role = 'NORMAL_USER';

-- ------------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS FOR SECURITY DEFINER BACKEND CHECKS
-- ------------------------------------------------------------------------------

-- Check if current user is SUPER_ADMIN
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'SUPER_ADMIN'
  );
$$;

-- Check if current user is ADMIN or SUPER_ADMIN
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('ADMIN', 'SUPER_ADMIN')
  );
$$;

-- ------------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) POLICIES
-- ------------------------------------------------------------------------------

-- A. Activity Logs: STRICTLY Super Admin Only
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated to view activity logs" ON public.activity_logs;
DROP POLICY IF EXISTS "Super Admin can view activity logs" ON public.activity_logs;
CREATE POLICY "Super Admin can view activity logs"
ON public.activity_logs FOR SELECT
TO authenticated
USING (public.is_super_admin());

DROP POLICY IF EXISTS "Authenticated users can insert activity logs" ON public.activity_logs;
CREATE POLICY "Authenticated users can insert activity logs"
ON public.activity_logs FOR INSERT
TO authenticated
WITH CHECK (true);

-- B. Profiles RLS: Hide Super Admin from standard Admin & Staff
DROP POLICY IF EXISTS "Allow authenticated users to read profiles" ON public.profiles;
CREATE POLICY "Allow authenticated users to read profiles"
ON public.profiles FOR SELECT
TO authenticated
USING (
  public.is_super_admin()
  OR role != 'SUPER_ADMIN'
);

-- ------------------------------------------------------------------------------
-- 4. SECURE SERVER-SIDE USER ADMINISTRATION RPCs
-- ------------------------------------------------------------------------------

-- Create User RPC with strict RBAC enforcement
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
    new_user_id UUID;
BEGIN
    -- Get caller's role
    SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();

    IF caller_role IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Unauthenticated user.';
    END IF;

    -- Security Rule: Only Super Admin can create Admin or Super Admin
    IF new_role IN ('SUPER_ADMIN', 'ADMIN') AND caller_role != 'SUPER_ADMIN' THEN
        RAISE EXCEPTION 'Access Denied: Only the Super Admin can provision Admin accounts.';
    END IF;

    -- Security Rule: Standard Admin can only provision STAFF
    IF caller_role NOT IN ('SUPER_ADMIN', 'ADMIN') THEN
        RAISE EXCEPTION 'Access Denied: You do not have permission to create users.';
    END IF;

    -- Normalize role
    IF new_role NOT IN ('SUPER_ADMIN', 'ADMIN', 'STAFF', 'NORMAL_USER') THEN
        RAISE EXCEPTION 'Invalid role specified.';
    END IF;

    -- Generate UUID
    new_user_id := gen_random_uuid();

    -- Create user in auth.users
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
        created_at,
        updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        new_user_id,
        'authenticated',
        'authenticated',
        new_email,
        crypt(new_password, gen_salt('bf')),
        now(),
        '{"provider":"email","providers":["email"]}',
        json_build_object('full_name', new_full_name),
        now(),
        now()
    );

    -- Create profile in public.profiles
    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        role
    ) VALUES (
        new_user_id,
        new_email,
        new_full_name,
        new_role
    );

    -- Log activity
    INSERT INTO public.activity_logs (
        user_id,
        user_email,
        action_type,
        module_name,
        record_id,
        details
    ) VALUES (
        auth.uid(),
        (SELECT email FROM public.profiles WHERE id = auth.uid()),
        'CREATE',
        'USER_MANAGEMENT',
        new_user_id::text,
        json_build_object('created_user_email', new_email, 'role', new_role)
    );

    RETURN json_build_object('success', true, 'user_id', new_user_id);
END;
$$;

-- Delete User RPC with Super Admin Immortality Protection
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
    super_admin_count INT;
BEGIN
    SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();
    SELECT role, email INTO target_role, target_email FROM public.profiles WHERE id = target_user_id;

    -- Security Rule: Never allow self-deletion
    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Security Violation: Cannot delete your own active account.';
    END IF;

    -- Security Rule: Never allow deletion of SUPER_ADMIN
    IF target_role = 'SUPER_ADMIN' THEN
        RAISE EXCEPTION 'Security Protection: The Super Admin account cannot be deleted or deactivated.';
    END IF;

    -- Security Rule: Standard Admin can only delete STAFF
    IF caller_role = 'ADMIN' AND target_role != 'STAFF' AND target_role != 'NORMAL_USER' THEN
        RAISE EXCEPTION 'Access Denied: Administrators are not authorized to delete other Admin accounts.';
    END IF;

    -- Security Rule: Ensure at least one SUPER_ADMIN always exists in system
    SELECT COUNT(*) INTO super_admin_count FROM public.profiles WHERE role = 'SUPER_ADMIN';
    IF super_admin_count < 1 THEN
        RAISE EXCEPTION 'System Integrity Violation: At least one Super Admin must exist.';
    END IF;

    -- Delete user (cascades to public.profiles)
    DELETE FROM auth.users WHERE id = target_user_id;

    -- Log activity
    INSERT INTO public.activity_logs (
        user_id,
        user_email,
        action_type,
        module_name,
        record_id,
        details
    ) VALUES (
        auth.uid(),
        (SELECT email FROM public.profiles WHERE id = auth.uid()),
        'DELETE',
        'USER_MANAGEMENT',
        target_user_id::text,
        json_build_object('deleted_user_email', target_email, 'role', target_role)
    );

    RETURN json_build_object('success', true);
END;
$$;

-- 5. Grant permissions and reload schema
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
