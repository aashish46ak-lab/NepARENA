-- Harden public form reads used by /$orgName/forms/$formId
-- Safe / idempotent. Apply in Supabase SQL editor if public form pages
-- still return "unavailable" after the app deploy of getPublicForm.
BEGIN;

-- Ensure published forms are selectable by anon + authenticated
DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed'));

-- Organizers already have "Public can read active organizers".
-- Grant EXECUTE on helper used by some organizer pages (idempotent).
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin()
  TO anon, authenticated, service_role;

-- Make sure registration_fee / payment_qr_url exist (from 51)
ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;

COMMIT;
