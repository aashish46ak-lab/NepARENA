-- ============================================================================
-- NepARENA — 68 · community_links write policies (organizer staff can save)
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60.
-- Migration 46 created these policies referencing public.is_admin(uid),
-- which may not exist on every database state — a missing helper makes
-- every community_links write fail with a permission error for
-- organizers. Recreate clean policies that only use helpers from
-- migration 60 (is_organizer_staff / is_platform_super_admin).
-- ============================================================================
BEGIN;

ALTER TABLE public.community_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cl_select" ON public.community_links;
CREATE POLICY "cl_select"
  ON public.community_links FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "cl_insert" ON public.community_links;
CREATE POLICY "cl_insert"
  ON public.community_links FOR INSERT
  TO authenticated
  WITH CHECK (
    (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
    OR (organizer_id IS NULL AND public.is_platform_super_admin())
  );

DROP POLICY IF EXISTS "cl_update" ON public.community_links;
CREATE POLICY "cl_update"
  ON public.community_links FOR UPDATE
  TO authenticated
  USING (
    (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
    OR (organizer_id IS NULL AND public.is_platform_super_admin())
  )
  WITH CHECK (
    (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
    OR (organizer_id IS NULL AND public.is_platform_super_admin())
  );

DROP POLICY IF EXISTS "cl_delete" ON public.community_links;
CREATE POLICY "cl_delete"
  ON public.community_links FOR DELETE
  TO authenticated
  USING (
    (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
    OR (organizer_id IS NULL AND public.is_platform_super_admin())
  );

COMMIT;
