-- ============================================================================
-- NepARENA — 64 · email notifications for form submissions (pg_net webhook)
--
-- Idempotent-ish (trigger/function replaced on re-run). Run AFTER 60.
--
-- Sends every form_submissions INSERT / payment_status UPDATE to the
-- `notify-form-submission` Edge Function:
--   supabase functions deploy notify-form-submission
--   supabase secrets set RESEND_API_KEY=... NOTIFY_FROM_EMAIL="..."
--
-- Prerequisites (one-time, Dashboard → Project Settings → Vault):
--   vault.create_secret('<service-role-key>', 'service_role_key')
--   vault.create_secret('https://<project-ref>.supabase.co', 'supabase_url')
-- If the vault secrets are absent this trigger is a silent no-op.
-- ============================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.notify_form_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1;
  SELECT decrypted_secret INTO v_key
    FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;

  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/notify-form-submission',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key
    ),
    body := jsonb_build_object(
      'type', TG_OP,
      'table', TG_TABLE_NAME,
      'record', to_jsonb(NEW),
      'old_record', CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END
    ),
    timeout_milliseconds := 5000
  );

  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN OTHERS THEN
  -- Never let notification failures break a submission/payment update.
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS form_submissions_notify ON public.form_submissions;
CREATE TRIGGER form_submissions_notify
  AFTER INSERT OR UPDATE OF payment_status ON public.form_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_form_submission();

COMMIT;
