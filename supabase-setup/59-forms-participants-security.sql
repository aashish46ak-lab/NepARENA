-- 59: Public participants list, one submission per account, manual entries,
--     organizer submission editing and platform-admin check.
-- Run once in the Supabase SQL editor. Safe to re-run. Never deletes submissions.
BEGIN;

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'pay_later',
  ADD COLUMN IF NOT EXISTS is_manual boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS manual_avatar_url text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

GRANT UPDATE (status, payment_status) ON public.form_submissions TO authenticated;

-- One submission per signed-in account per form (DB level).
-- Created only when existing data has no duplicates; otherwise a notice lists the fix.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'form_submissions_one_per_user') THEN
    IF EXISTS (
      SELECT 1 FROM public.form_submissions WHERE user_id IS NOT NULL
      GROUP BY form_id, user_id HAVING count(*) > 1
    ) THEN
      RAISE NOTICE 'Duplicate submissions exist for some accounts; remove duplicates in the dashboard, then re-run this file to add the unique index.';
    ELSE
      CREATE UNIQUE INDEX form_submissions_one_per_user ON public.form_submissions(form_id, user_id) WHERE user_id IS NOT NULL;
    END IF;
  END IF;
END $$;

-- Platform admin check callable by the server with the caller's own JWT.
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO anon, authenticated;

-- Field classification used for the public list (private data never leaves the DB).
CREATE OR REPLACE FUNCTION public.form_field_role(p_field jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_field->>'field_type' IN ('heading','info','file','image','email','phone','url','textarea','date') THEN 'private'
    WHEN (p_field->>'label') ~* '(e-?mail|phone|whats ?app|mobile|contact|address|payment|transaction|txn|password|citizen)' THEN 'private'
    WHEN (p_field->>'label') ~* 'in.?game' THEN 'ingame'
    WHEN (p_field->>'label') ~* '(game ?id|player ?id|\muid\M|konami|efootball ?id)' THEN 'game_id'
    WHEN (p_field->>'label') ~* '(full ?name|player ?name|display ?name|^ *name *$)' THEN 'name'
    WHEN p_field->>'field_type' IN ('text','select','radio','number','yes_no','checkboxes') THEN 'public'
    ELSE 'private'
  END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_form_participants(p_form_id uuid)
RETURNS TABLE (
  sn bigint, avatar_url text, player_name text, ingame_name text, game_id text,
  details jsonb, payment_status text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE frm public.forms;
BEGIN
  SELECT * INTO frm FROM public.forms WHERE id = p_form_id AND status IN ('active','closed');
  IF NOT FOUND THEN RETURN; END IF;
  RETURN QUERY
  WITH fields AS (
    SELECT f.value AS field, public.form_field_role(f.value) AS role
    FROM jsonb_array_elements(frm.fields) f
    WHERE coalesce((f.value->>'visible')::boolean, true)
  ), subs AS (
    SELECT s.*, row_number() OVER (ORDER BY s.submitted_at, s.id) AS rn
    FROM public.form_submissions s
    WHERE s.form_id = p_form_id AND s.status <> 'rejected'
  )
  SELECT
    subs.rn,
    coalesce(subs.manual_avatar_url, pm.avatar_url),
    coalesce(
      (SELECT subs.submission_data->>(fl.field->>'id') FROM fields fl WHERE fl.role = 'name' AND coalesce(subs.submission_data->>(fl.field->>'id'),'') <> '' LIMIT 1),
      pm.full_name, pm.username, 'Player'),
    (SELECT subs.submission_data->>(fl.field->>'id') FROM fields fl WHERE fl.role = 'ingame' AND coalesce(subs.submission_data->>(fl.field->>'id'),'') <> '' LIMIT 1),
    (SELECT subs.submission_data->>(fl.field->>'id') FROM fields fl WHERE fl.role = 'game_id' AND coalesce(subs.submission_data->>(fl.field->>'id'),'') <> '' LIMIT 1),
    coalesce((
      SELECT jsonb_object_agg(fl.field->>'label', subs.submission_data->(fl.field->>'id'))
      FROM fields fl WHERE fl.role = 'public' AND subs.submission_data ? (fl.field->>'id')
    ), '{}'::jsonb),
    CASE WHEN subs.payment_status = 'paid' THEN 'paid' ELSE 'pending' END
  FROM subs
  LEFT JOIN public.profiles pm ON pm.id = subs.user_id
  ORDER BY subs.rn;
END;
$$;
REVOKE ALL ON FUNCTION public.get_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_form_participants(uuid) TO anon, authenticated;

-- Has the signed-in account already submitted this form?
CREATE OR REPLACE FUNCTION public.my_form_submission_exists(p_form_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.form_submissions WHERE form_id = p_form_id AND user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_form_submission_exists(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_form_submission_exists(uuid) TO authenticated;

-- Organizer: add a player manually (no user account attached).
CREATE OR REPLACE FUNCTION public.add_manual_form_submission(
  p_form_id uuid, p_email text, p_answers jsonb, p_payment_status text DEFAULT 'pending', p_avatar_url text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid; em text := lower(trim(coalesce(p_email,'')));
BEGIN
  IF NOT public.can_manage_form(p_form_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  PERFORM 1 FROM public.forms WHERE id = p_form_id FOR UPDATE;
  IF em = '' THEN em := 'manual-entry@neparena.local'; END IF;
  IF char_length(em) > 255 OR em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Valid email required'; END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text) > 600000 THEN RAISE EXCEPTION 'Invalid answers'; END IF;
  IF p_payment_status NOT IN ('pending','paid') THEN RAISE EXCEPTION 'Invalid payment status'; END IF;
  IF p_avatar_url IS NOT NULL AND p_avatar_url !~ '^https://' THEN RAISE EXCEPTION 'Invalid picture'; END IF;
  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status, is_manual, manual_avatar_url)
  VALUES (p_form_id, NULL, em, p_answers, 'approved', p_payment_status, true, p_avatar_url)
  RETURNING id INTO new_id;
  UPDATE public.forms SET registration_count = registration_count + 1 WHERE id = p_form_id;
  RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.add_manual_form_submission(uuid, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_manual_form_submission(uuid, text, jsonb, text, text) TO authenticated;

-- Organizer: edit submitted answers.
CREATE OR REPLACE FUNCTION public.update_form_submission_answers(p_id uuid, p_answers jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid;
BEGIN
  SELECT form_id INTO fid FROM public.form_submissions WHERE id = p_id;
  IF fid IS NULL OR NOT public.can_manage_form(fid) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text) > 600000 THEN RAISE EXCEPTION 'Invalid answers'; END IF;
  UPDATE public.form_submissions SET submission_data = p_answers, updated_at = now() WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_form_submission_answers(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_form_submission_answers(uuid, jsonb) TO authenticated;

COMMIT;
