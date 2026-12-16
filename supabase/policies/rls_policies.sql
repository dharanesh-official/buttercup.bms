-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.self_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- PROFILES POLICIES
-- Normal users can view profiles. Only ADMIN can create/update/delete profiles.
-- Individual users can update their own profile name if needed.
-- ------------------------------------------------------------------------------
CREATE POLICY "Allow authenticated users to read profiles"
ON public.profiles FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Allow admin to insert profiles"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (public.is_admin());

CREATE POLICY "Allow admin or owner to update profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (public.is_admin() OR auth.uid() = id)
WITH CHECK (
  public.is_super_admin()
  OR (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
  )
  OR (
    public.is_admin()
    AND role != 'SUPER_ADMIN'
  )
);

CREATE POLICY "Allow only admin to delete profile"
ON public.profiles FOR DELETE
TO authenticated
USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- CATEGORIES POLICIES
-- Authenticated users (Admin & Normal Users) can read, insert, update categories.
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can select categories"
ON public.categories FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert categories"
ON public.categories FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update categories"
ON public.categories FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Only admin can delete categories"
ON public.categories FOR DELETE
TO authenticated
USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- ARTISTS POLICIES
-- Authenticated users can manage artists (1-2 authorized operators)
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can view artists"
ON public.artists FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert artists"
ON public.artists FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update artists"
ON public.artists FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete artists"
ON public.artists FOR DELETE
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- EVENTS POLICIES (Shared by Calendar and Event Management)
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can view events"
ON public.events FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert events"
ON public.events FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update events"
ON public.events FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete events"
ON public.events FOR DELETE
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- EVENT SERVICES POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can view event services"
ON public.event_services FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert event services"
ON public.event_services FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update event services"
ON public.event_services FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete event services"
ON public.event_services FOR DELETE
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- EVENT EXPENSES POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can view event expenses"
ON public.event_expenses FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert event expenses"
ON public.event_expenses FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update event expenses"
ON public.event_expenses FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete event expenses"
ON public.event_expenses FOR DELETE
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- SELF FEEDBACK POLICIES
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can view self feedback"
ON public.self_feedback FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can insert self feedback"
ON public.self_feedback FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "Authenticated users can update self feedback"
ON public.self_feedback FOR UPDATE
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can delete self feedback"
ON public.self_feedback FOR DELETE
TO authenticated
USING (true);

-- ------------------------------------------------------------------------------
-- ACTIVITY LOGS POLICIES
-- Any authenticated action can record an audit log.
-- ONLY ADMIN CAN VIEW ACTIVITY LOGS.
-- ------------------------------------------------------------------------------
CREATE POLICY "Authenticated users can insert activity logs"
ON public.activity_logs FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Only admin can view activity logs"
ON public.activity_logs FOR SELECT
TO authenticated
USING (public.is_admin());

-- Deny update and delete on activity logs to preserve audit integrity
CREATE POLICY "No one can update activity logs"
ON public.activity_logs FOR UPDATE
TO authenticated
USING (false);

CREATE POLICY "No one can delete activity logs"
ON public.activity_logs FOR DELETE
TO authenticated
USING (false);
