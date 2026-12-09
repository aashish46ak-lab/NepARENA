-- Manual payment status for form submissions.
BEGIN;
ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'form_submissions_payment_status_check') THEN
    ALTER TABLE public.form_submissions
      ADD CONSTRAINT form_submissions_payment_status_check
      CHECK (payment_status IN ('pending', 'paid'));
  END IF;
END $$;
UPDATE public.form_submissions SET payment_status = 'pending'
WHERE payment_status IS NULL OR payment_status NOT IN ('pending', 'paid');
GRANT UPDATE (status, payment_status) ON public.form_submissions TO authenticated;
COMMENT ON COLUMN public.form_submissions.payment_status IS
  'pending | paid. Set only by organizer/admin review. Never auto from QR/SS upload.';
COMMIT;
