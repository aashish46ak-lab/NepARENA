-- Ensure payment_status works for Paid/Unpaid toggle
ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';

DO $$ BEGIN
  ALTER TABLE public.form_submissions DROP CONSTRAINT IF EXISTS form_submissions_payment_status_check;
  ALTER TABLE public.form_submissions
    ADD CONSTRAINT form_submissions_payment_status_check
    CHECK (payment_status IN ('unpaid', 'paid', 'pending'));
EXCEPTION WHEN others THEN NULL;
END $$;

UPDATE public.form_submissions SET payment_status = 'unpaid' WHERE payment_status IS NULL;

GRANT UPDATE (status, payment_status) ON public.form_submissions TO authenticated;

CREATE OR REPLACE FUNCTION public.set_submission_payment_status(
  p_submission_id uuid,
  p_payment_status text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  fid uuid;
BEGIN
  IF p_payment_status NOT IN ('unpaid', 'paid', 'pending') THEN
    RAISE EXCEPTION 'Invalid payment status';
  END IF;
  SELECT form_id INTO fid FROM public.form_submissions WHERE id = p_submission_id;
  IF fid IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF NOT public.can_manage_form(fid) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  UPDATE public.form_submissions SET payment_status = p_payment_status WHERE id = p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_submission_payment_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_submission_payment_status(uuid, text) TO authenticated;
