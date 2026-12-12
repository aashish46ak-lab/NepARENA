-- ============================================================================
-- NepARENA — 62 · per-organizer dashboard_id for /:orgname/dashboard/:dashboardid URLs
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60 + 61.
-- Adds a stable, unguessable-per-tenant dashboard identifier column.
-- The frontend guard cross-checks (slug, dashboard_id) against the caller's
-- organizer_members row; RLS (migration 60) remains the real enforcement —
-- every tenant table is already scoped by organizer_id + is_organizer_staff.
-- ============================================================================
BEGIN;

ALTER TABLE public.organizers
  ADD COLUMN IF NOT EXISTS dashboard_id uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS organizers_dashboard_id_uidx
  ON public.organizers (dashboard_id);

COMMENT ON COLUMN public.organizers.dashboard_id IS
  'Stable identifier used in /:orgname/dashboard/:dashboardid/... URLs. Must match the organizer slug for the signed-in user to enter that dashboard.';

-- Resolve "where is MY dashboard?" server-side from auth.uid() only —
-- the client can never talk the server into another tenant's dashboard.
CREATE OR REPLACE FUNCTION public.my_dashboard_target()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'organizer_id', o.id,
    'slug', o.slug,
    'dashboard_id', o.dashboard_id,
    'role', m.role
  )
  FROM public.organizer_members m
  JOIN public.organizers o ON o.id = m.organizer_id
  WHERE m.user_id = auth.uid()
    AND o.status IN ('active', 'pending')
  ORDER BY m.created_at ASC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.my_dashboard_target() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_dashboard_target() TO authenticated;

COMMIT;
