-- ============================================================================
-- NepARENA — 69 · fixture generation policies (organizer staff writes)
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60.
--
-- BUG FIXED: matchdays policies (from migration 07) only allowed platform
-- admins (public.is_admin), so an organizer generating fixtures failed
-- with "You don't have permission to do that" on the matchdays INSERT
-- (and DELETE on regenerate). Recreate matchdays + matches + standings
-- policies scoped to the owning organizer's staff via
-- public.is_organizer_staff(public.tournament_organizer_id(...))
-- (helpers from migrations 46/49/60). Public read access is preserved.
-- ============================================================================
BEGIN;

-- ── matchdays ───────────────────────────────────────────────────────────────
ALTER TABLE public.matchdays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "matchdays read" ON public.matchdays;
CREATE POLICY "matchdays read"
  ON public.matchdays FOR SELECT
  TO anon, authenticated
  USING (
    is_published
    OR public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "matchdays admin ins" ON public.matchdays;
CREATE POLICY "matchdays admin ins"
  ON public.matchdays FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "matchdays admin upd" ON public.matchdays;
CREATE POLICY "matchdays admin upd"
  ON public.matchdays FOR UPDATE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  )
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "matchdays admin del" ON public.matchdays;
CREATE POLICY "matchdays admin del"
  ON public.matchdays FOR DELETE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

-- ── matches (re-assert migration 46 staff policies) ───────────────────────
DROP POLICY IF EXISTS "matches_staff_insert" ON public.matches;
CREATE POLICY "matches_staff_insert"
  ON public.matches FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "matches_staff_update" ON public.matches;
CREATE POLICY "matches_staff_update"
  ON public.matches FOR UPDATE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  )
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "matches_staff_delete" ON public.matches;
CREATE POLICY "matches_staff_delete"
  ON public.matches FOR DELETE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

-- ── tournament_standings (recomputeStandings writes on result save) ───────
ALTER TABLE public.tournament_standings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "standings_select_public" ON public.tournament_standings;
CREATE POLICY "standings_select_public"
  ON public.tournament_standings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "standings_staff_insert" ON public.tournament_standings;
CREATE POLICY "standings_staff_insert"
  ON public.tournament_standings FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "standings_staff_update" ON public.tournament_standings;
CREATE POLICY "standings_staff_update"
  ON public.tournament_standings FOR UPDATE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  )
  WITH CHECK (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS "standings_staff_delete" ON public.tournament_standings;
CREATE POLICY "standings_staff_delete"
  ON public.tournament_standings FOR DELETE
  TO authenticated
  USING (
    public.is_organizer_staff(public.tournament_organizer_id(tournament_id))
    OR public.is_platform_super_admin()
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
