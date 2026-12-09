-- Harden public form + organizer reads used by /$orgName/forms/$formId and /o/$slug/forms
-- Safe / idempotent. MUST be applied in Supabase SQL editor for guest access.
BEGIN;

-- Critical: policies on organizers evaluate is_platform_super_admin() for ALL roles.
-- Without EXECUTE for anon, any SELECT on organizers fails with 42501 even when
-- another policy (status = 'active') would allow the row.
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin()
  TO anon, authenticated, service_role;

-- Also grant is_admin if present (older policies may reference it)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_admin'
  ) THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO anon, authenticated, service_role';
  END IF;
END $$;

-- Ensure published forms are selectable by anon + authenticated
DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed'));

-- Public can read active organizers (re-assert)
DROP POLICY IF EXISTS "Public can read active organizers" ON public.organizers;
CREATE POLICY "Public can read active organizers"
  ON public.organizers FOR SELECT
  TO anon, authenticated
  USING (status = 'active');

-- Fee / QR columns (from 51)
ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;

COMMIT;
