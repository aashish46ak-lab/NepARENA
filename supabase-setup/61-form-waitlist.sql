-- ============================================================================
-- NepARENA — 61 · form waitlist (slots-full capture)
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60.
-- When a form reaches max_registrations, players join the waitlist instead
-- of hitting a dead "closed" page. Only the owning organizer's staff can
-- read the list (via public.is_organizer_staff from migration 60).
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.form_waitlist (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id    uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  email      text NOT NULL,
  name       text,
  user_id    uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT form_waitlist_email_shape CHECK (position('@' in email) > 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS form_waitlist_form_email_uidx
  ON public.form_waitlist (form_id, lower(email));

CREATE INDEX IF NOT EXISTS form_waitlist_form_id_idx
  ON public.form_waitlist (form_id, created_at);

ALTER TABLE public.form_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS form_waitlist_public_insert ON public.form_waitlist;
CREATE POLICY form_waitlist_public_insert
  ON public.form_waitlist FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    email IS NOT NULL AND char_length(email) BETWEEN 5 AND 254
    AND char_length(coalesce(name, '')) <= 120
  );

DROP POLICY IF EXISTS form_waitlist_staff_read ON public.form_waitlist;
CREATE POLICY form_waitlist_staff_read
  ON public.form_waitlist FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.forms f
      WHERE f.id = form_waitlist.form_id
        AND public.is_organizer_staff(f.organizer_id)
    )
  );

DROP POLICY IF EXISTS form_waitlist_staff_delete ON public.form_waitlist;
CREATE POLICY form_waitlist_staff_delete
  ON public.form_waitlist FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.forms f
      WHERE f.id = form_waitlist.form_id
        AND public.is_organizer_staff(f.organizer_id)
    )
  );

COMMIT;
