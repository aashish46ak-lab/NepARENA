-- 59: Public participants list, one submission per account, manual entries,
--     organizer submission editing and platform-admin check.
-- Run once in the Supabase SQL editor. Safe to re-run. Never deletes submissions.
-- Creates forms/form_submissions if missing so 50 is not a hard prerequisite.
BEGIN;

CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 150),
  cover_image text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  start_date timestamptz,
  end_date timestamptz,
  max_registrations integer CHECK (max_registrations BETWEEN 1 AND 100000),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'),
  registration_count integer NOT NULL DEFAULT 0 CHECK (registration_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date > start_date)
);

CREATE TABLE IF NOT EXISTS public.form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text NOT NULL CHECK (char_length(user_email) <= 255),
  submission_data jsonb NOT NULL CHECK (jsonb_typeof(submission_data) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.forms TO anon, authenticated;
GRANT ALL ON public.forms TO service_role;
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.form_submissions TO authenticated;
GRANT UPDATE (status) ON public.form_submissions TO authenticated;
GRANT ALL ON public.form_submissions TO service_role;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.organizers WHERE id = p_org AND owner_user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.organizer_members WHERE organizer_id = p_org AND user_id = auth.uid() AND role IN ('owner','admin','moderator'))
  );
$$;
REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;

-- Keep the existing RPC parameter name stable. PostgreSQL rejects CREATE OR
-- REPLACE when an input argument is renamed, even when the SQL type is unchanged.
CREATE OR REPLACE FUNCTION public.can_manage_form(p_form_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id = p_form_id
      AND public.can_manage_registration_forms(f.organizer_id)
  );
$$;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'pay_later',
  ADD COLUMN IF NOT EXISTS is_manual boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS manual_avatar_url text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;
GRANT UPDATE (status, payment_status) ON public.form_submissions TO authenticated;

DO $$ BEGIN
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

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  frm public.forms%ROWTYPE;
  result jsonb := '[]'::jsonb;
  rec record;
  field_elem jsonb;
  field_role text;
  label text;
  answer text;
  avatar text;
  profile_name text;
  player_name text;
  in_game text;
  game_id text;
  details jsonb;
  pay text;
BEGIN
  SELECT * INTO frm FROM public.forms WHERE id = p_form_id AND status IN ('active','closed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Form not found or not public'; END IF;

  FOR rec IN
    SELECT s.id, s.user_id, s.submission_data, s.payment_status, s.submitted_at
    FROM public.form_submissions s
    WHERE s.form_id = p_form_id AND coalesce(s.status, 'pending') <> 'rejected'
    ORDER BY s.submitted_at, s.id
  LOOP
    avatar := NULL;
    profile_name := NULL;
    player_name := NULL;
    in_game := NULL;
    game_id := NULL;
    details := '{}'::jsonb;

    IF rec.user_id IS NOT NULL THEN
      SELECT p.avatar_url, coalesce(nullif(p.full_name, ''), nullif(p.username, ''))
      INTO avatar, profile_name
      FROM public.profiles p WHERE p.id = rec.user_id;
    END IF;

    FOR field_elem IN SELECT value FROM jsonb_array_elements(coalesce(frm.fields, '[]'::jsonb))
    LOOP
      IF NOT coalesce((field_elem->>'visible')::boolean, true) THEN CONTINUE; END IF;
      field_role := public.form_field_role(field_elem);
      IF field_role = 'private' THEN CONTINUE; END IF;
      label := coalesce(field_elem->>'label', 'Detail');
      answer := rec.submission_data ->> (field_elem->>'id');
      IF answer IS NULL OR btrim(answer) = '' OR answer = 'null' THEN CONTINUE; END IF;

      IF field_role = 'name' AND player_name IS NULL THEN
        player_name := left(answer, 80);
      ELSIF field_role = 'ingame' AND in_game IS NULL THEN
        in_game := left(answer, 80);
      ELSIF field_role = 'game_id' AND game_id IS NULL THEN
        game_id := left(answer, 80);
      ELSIF char_length(answer) <= 80 THEN
        details := details || jsonb_build_object(label, left(answer, 80));
      END IF;
    END LOOP;

    pay := CASE WHEN rec.payment_status = 'paid' THEN 'Paid' ELSE 'Unpaid' END;
    result := result || jsonb_build_array(jsonb_build_object(
      'id', rec.id,
      'player_name', coalesce(player_name, profile_name, 'Player'),
      'in_game_name', coalesce(in_game, '—'),
      'game_id', coalesce(game_id, '—'),
      'avatar_url', avatar,
      'other', details,
      'payment_status', pay,
      'submitted_at', rec.submitted_at
    ));
  END LOOP;

  RETURN jsonb_build_object('form', jsonb_build_object(
    'id', frm.id, 'title', frm.title, 'event_name', frm.event_name,
    'description', frm.description, 'cover_image', frm.cover_image,
    'registration_fee', coalesce(frm.registration_fee, 0),
    'registration_count', frm.registration_count, 'organizer_id', frm.organizer_id
  ), 'participants', result);
END;
$$;
REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.my_form_submission_exists(p_form_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.form_submissions WHERE form_id = p_form_id AND user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.my_form_submission_exists(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_form_submission_exists(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_manual_form_submission(
  p_form_id uuid, p_email text, p_answers jsonb,
  p_payment_status text DEFAULT 'pending', p_avatar_url text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid; em text := lower(trim(coalesce(p_email, '')));
BEGIN
  IF NOT public.can_manage_form(p_form_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  PERFORM 1 FROM public.forms WHERE id = p_form_id FOR UPDATE;
  IF em = '' THEN em := 'manual-entry@neparena.local'; END IF;
  IF char_length(em) > 255 OR em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Valid email required'; END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text) > 600000 THEN RAISE EXCEPTION 'Invalid answers'; END IF;
  IF p_payment_status NOT IN ('pending','paid') THEN RAISE EXCEPTION 'Invalid payment status'; END IF;
  IF p_avatar_url IS NOT NULL AND p_avatar_url !~ '^https://' THEN RAISE EXCEPTION 'Invalid picture'; END IF;
  INSERT INTO public.form_submissions (form_id,user_id,user_email,submission_data,status,payment_status,is_manual,manual_avatar_url)
  VALUES (p_form_id,NULL,em,p_answers,'approved',p_payment_status,true,p_avatar_url)
  RETURNING id INTO new_id;
  UPDATE public.forms SET registration_count = registration_count + 1 WHERE id = p_form_id;
  RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.add_manual_form_submission(uuid,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_manual_form_submission(uuid,text,jsonb,text,text) TO authenticated;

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
REVOKE ALL ON FUNCTION public.update_form_submission_answers(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_form_submission_answers(uuid,jsonb) TO authenticated;

COMMIT;
