
CREATE TABLE IF NOT EXISTS public.security_rate_limits (
    rate_key TEXT PRIMARY KEY,
    hits INT NOT NULL DEFAULT 1,
    window_start TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    last_hit TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON public.security_rate_limits(window_start);

-- Atomic sliding-window rate limit checker
CREATE OR REPLACE FUNCTION public.check_rate_limit(
    p_key TEXT,
    p_max_hits INT,
    p_window_seconds INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
    v_record public.security_rate_limits%ROWTYPE;
    v_remaining_seconds INT;
BEGIN
    -- Prune expired keys periodically
    IF random() < 0.05 THEN
        DELETE FROM public.security_rate_limits
        WHERE last_hit < (v_now - (p_window_seconds || ' seconds')::INTERVAL);
    END IF;

    SELECT * INTO v_record FROM public.security_rate_limits WHERE rate_key = p_key FOR UPDATE;

    IF NOT FOUND THEN
        -- First hit in new window
        INSERT INTO public.security_rate_limits (rate_key, hits, window_start, last_hit)
        VALUES (p_key, 1, v_now, v_now);
        RETURN jsonb_build_object(
            'allowed', true,
            'hits', 1,
            'remaining', p_max_hits - 1,
            'retry_after_seconds', 0
        );
    END IF;

    -- Check if existing window has expired
    IF v_record.window_start + (p_window_seconds || ' seconds')::INTERVAL <= v_now THEN
        -- Window expired, reset counter
        UPDATE public.security_rate_limits
        SET hits = 1,
            window_start = v_now,
            last_hit = v_now
        WHERE rate_key = p_key;

        RETURN jsonb_build_object(
            'allowed', true,
            'hits', 1,
            'remaining', p_max_hits - 1,
            'retry_after_seconds', 0
        );
    END IF;

    -- Existing window is active
    IF v_record.hits >= p_max_hits THEN
        v_remaining_seconds := GREATEST(1, EXTRACT(EPOCH FROM (v_record.window_start + (p_window_seconds || ' seconds')::INTERVAL - v_now))::INT);
        RETURN jsonb_build_object(
            'allowed', false,
            'hits', v_record.hits,
            'remaining', 0,
            'retry_after_seconds', v_remaining_seconds
        );
    END IF;

    -- Increment hits
    UPDATE public.security_rate_limits
    SET hits = hits + 1,
        last_hit = v_now
    WHERE rate_key = p_key;

    RETURN jsonb_build_object(
        'allowed', true,
        'hits', v_record.hits + 1,
        'remaining', p_max_hits - (v_record.hits + 1),
        'retry_after_seconds', 0
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. IMMUTABLE APPEND-ONLY AUDIT TRAIL TRIGGER
-- Prevents any user or admin from altering or deleting past activity logs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_audit_log_tampering()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RAISE EXCEPTION 'SECURITY VIOLATION: Audit logs are strictly immutable and cannot be updated or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_log_tampering ON public.activity_logs;
CREATE TRIGGER trg_prevent_audit_log_tampering
BEFORE UPDATE OR DELETE ON public.activity_logs
FOR EACH ROW
EXECUTE FUNCTION public.prevent_audit_log_tampering();

-- ------------------------------------------------------------------------------
-- 3. SUPER ADMIN IMMUTABILITY & ANTI-LOCKOUT TRIGGER
-- Ensures at least one active Super Admin always exists and cannot be deleted
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_super_admin_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_super_admin_count INT;
    v_caller_role TEXT;
BEGIN
    -- Check how many Super Admins currently exist
    SELECT count(*) INTO v_super_admin_count FROM public.profiles WHERE role = 'SUPER_ADMIN';

    -- Check caller's role
    SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

    -- On DELETE:
    IF TG_OP = 'DELETE' THEN
        IF OLD.role = 'SUPER_ADMIN' THEN
            IF v_super_admin_count <= 1 THEN
                RAISE EXCEPTION 'SECURITY LOCKOUT PREVENTION: The primary Super Admin account cannot be deleted.';
            END IF;
            IF v_caller_role != 'SUPER_ADMIN' THEN
                RAISE EXCEPTION 'ACCESS DENIED: Only a Super Admin can remove another Super Admin.';
            END IF;
        END IF;
        RETURN OLD;
    END IF;

    -- On UPDATE:
    IF TG_OP = 'UPDATE' THEN
        -- Prevent demoting the only Super Admin
        IF OLD.role = 'SUPER_ADMIN' AND NEW.role != 'SUPER_ADMIN' AND v_super_admin_count <= 1 THEN
            RAISE EXCEPTION 'SECURITY LOCKOUT PREVENTION: At least one active Super Admin must always exist.';
        END IF;

        -- Non-super-admins (and self-updating users) cannot escalate any role (including ADMIN or SUPER_ADMIN)
        IF NEW.role IS DISTINCT FROM OLD.role THEN
            IF v_caller_role != 'SUPER_ADMIN' AND auth.uid() IS NOT NULL THEN
                RAISE EXCEPTION 'ACCESS DENIED: Only a Super Admin can modify user roles.';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_super_admin_account ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_account
BEFORE UPDATE OR DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_super_admin_account();

-- ------------------------------------------------------------------------------
-- 4. SECURITY DEFINER RBAC HELPERS (AVOID RECURSIVE RLS ON PROFILES)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND UPPER(TRIM(role)) = 'SUPER_ADMIN'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND UPPER(TRIM(role)) IN ('ADMIN', 'SUPER_ADMIN')
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT UPPER(TRIM(role)) FROM public.profiles WHERE id = auth.uid() LIMIT 1),
    'STAFF'
  );
$$;

-- ------------------------------------------------------------------------------
-- 5. HARDENED ROW LEVEL SECURITY (RLS) POLICIES
-- Strict role-based isolation across all application tables
-- ------------------------------------------------------------------------------

-- Ensure RLS is active on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bce_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bce_finance_settings ENABLE ROW LEVEL SECURITY;

-- Rate Limits table RLS: accessible only by postgres/backend functions
DROP POLICY IF EXISTS "Rate limits internal access only" ON public.security_rate_limits;
CREATE POLICY "Rate limits internal access only"
ON public.security_rate_limits FOR ALL
TO authenticated
USING (public.is_admin());

-- Activity Logs: Append-only for authenticated operators scoped to own user_id; SELECT restricted to Super Admin
DROP POLICY IF EXISTS "Authenticated operators can record activity logs" ON public.activity_logs;
CREATE POLICY "Authenticated operators can record activity logs"
ON public.activity_logs FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Super Admin only can inspect activity logs" ON public.activity_logs;
CREATE POLICY "Super Admin only can inspect activity logs"
ON public.activity_logs FOR SELECT
TO authenticated
USING (public.is_super_admin());

-- Profiles UPDATE policy: uses SECURITY DEFINER helpers to prevent RLS recursion
DROP POLICY IF EXISTS "Allow admin or owner to update profile" ON public.profiles;
CREATE POLICY "Allow admin or owner to update profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (public.is_admin() OR auth.uid() = id)
WITH CHECK (
    public.is_super_admin()
    OR (
        auth.uid() = id
        AND role = public.get_my_role()
    )
    OR (
        public.is_admin()
        AND role != 'SUPER_ADMIN'
    )
);

-- Profiles SELECT policy: uses SECURITY DEFINER helpers so PostgreSQL never recurses (42P17)
DROP POLICY IF EXISTS "Allow authenticated users to read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles read policy" ON public.profiles;
CREATE POLICY "Profiles read policy"
ON public.profiles FOR SELECT
TO authenticated
USING (
    auth.uid() = id
    OR public.is_super_admin()
    OR (public.is_admin() AND role != 'SUPER_ADMIN')
);

-- ------------------------------------------------------------------------------
-- 6. DENIAL-OF-SERVICE (DoS) MITIGATION & PERFORMANCE INDEXES
-- Prevents database CPU/IO saturation from unindexed table scans
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_timestamp ON public.activity_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_date_status ON public.events(event_date, status);
CREATE INDEX IF NOT EXISTS idx_event_expenses_event ON public.event_expenses(event_id, expense_amount);
CREATE INDEX IF NOT EXISTS idx_bce_transactions_composite ON public.bce_transactions(type, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_venues_composite ON public.venues(city, capacity);

-- Enable query statement timeout safely (skip gracefully if dashboard role lacks ALTER DATABASE privilege)
DO $$
BEGIN
    ALTER DATABASE postgres SET statement_timeout = '15s';
EXCEPTION
    WHEN insufficient_privilege THEN NULL;
END $$;

-- ------------------------------------------------------------------------------
-- 7. PERMISSIONS & SCHEMA CACHE RELOAD
-- ------------------------------------------------------------------------------
GRANT ALL ON TABLE public.security_rate_limits TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT ALL ON TABLE public.activity_logs TO authenticated;

NOTIFY pgrst, 'reload schema';
