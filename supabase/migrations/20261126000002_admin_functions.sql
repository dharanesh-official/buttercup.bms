-- ==============================================================================
-- SECURE SERVER-SIDE USER ADMINISTRATION
-- Supabase Edge Function / PostgreSQL RPC for Admin User Management
-- ==============================================================================

-- Function for Admin to create users securely without exposing Service Role Key
CREATE OR REPLACE FUNCTION public.admin_create_user(
    new_email TEXT,
    new_password TEXT,
    new_full_name TEXT,
    new_role user_role DEFAULT 'NORMAL_USER'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    new_user_id UUID;
BEGIN
    -- Enforce Admin check
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can create users.';
    END IF;

    -- Validate role
    IF new_role NOT IN ('ADMIN', 'NORMAL_USER') THEN
        RAISE EXCEPTION 'Invalid user role.';
    END IF;

    -- Generate UUID for new user
    new_user_id := gen_random_uuid();

    -- Insert into auth.users using crypt for password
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

    -- Insert into public.profiles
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

    -- Record in activity logs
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

-- Function for Admin to delete a user securely
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    target_email TEXT;
BEGIN
    -- Enforce Admin check
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can delete users.';
    END IF;

    -- Prevent self-deletion
    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Security Violation: Cannot delete your own administrative account.';
    END IF;

    SELECT email INTO target_email FROM public.profiles WHERE id = target_user_id;

    -- Delete from auth.users (cascades to public.profiles)
    DELETE FROM auth.users WHERE id = target_user_id;

    -- Record in activity logs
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
        json_build_object('deleted_user_email', target_email)
    );

    RETURN json_build_object('success', true);
END;
$$;
