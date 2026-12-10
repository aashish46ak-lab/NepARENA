-- Public participants list + payment_status + manual entry + one-account unique

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';

DO $$ BEGIN
  ALTER TABLE public.form_submissions
    DROP CONSTRAINT IF EXISTS form_submissions_payment_status_check;
  ALTER TABLE public.form_submissions
    ADD CONSTRAINT form_submissions_payment_status_check
    CHECK (payment_status IN ('unpaid', 'paid', 'pending'));
EXCEPTION WHEN others THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_user_uidx
  ON public.form_submissions (form_id, user_id)
  WHERE user_id IS NOT NULL;

GRANT UPDATE (status, payment_status, submission_data, user_email) ON public.form_submissions TO authenticated;

CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.forms;
  result jsonb := '[]'::jsonb;
  rec record;
  field_elem jsonb;
  label_key text;
  answer_text text;
  avatar text;
  player_name text;
  in_game text;
  game_id text;
  other jsonb;
  pay text;
  profile_name text;
BEGIN
  SELECT * INTO form_row FROM public.forms WHERE id = p_form_id;
  IF NOT FOUND OR form_row.status NOT IN ('active', 'closed') THEN
    RAISE EXCEPTION 'Form not found';
  END IF;

  FOR rec IN
    SELECT fs.id, fs.user_id, fs.submission_data, fs.payment_status, fs.submitted_at
    FROM public.form_submissions fs
    WHERE fs.form_id = p_form_id
    ORDER BY fs.submitted_at ASC
  LOOP
    player_name := NULL;
    in_game := NULL;
    game_id := NULL;
    other := '{}'::jsonb;
    avatar := NULL;
    profile_name := NULL;

    IF rec.user_id IS NOT NULL THEN
      SELECT pm.avatar_url, coalesce(nullif(pm.full_name, ''), nullif(pm.username, ''))
        INTO avatar, profile_name
      FROM public.public_members pm
      WHERE pm.id = rec.user_id;
    END IF;

    FOR field_elem IN SELECT value FROM jsonb_array_elements(form_row.fields)
    LOOP
      IF NOT coalesce((field_elem->>'visible')::boolean, true) THEN CONTINUE; END IF;
      IF field_elem->>'field_type' IN ('heading', 'info', 'file', 'image', 'email', 'phone') THEN CONTINUE; END IF;

      label_key := lower(coalesce(field_elem->>'label', ''));
      answer_text := rec.submission_data ->> (field_elem->>'id');
      IF answer_text IS NULL OR answer_text = '' OR answer_text = 'null' THEN CONTINUE; END IF;

      IF label_key ~ '(full[[:space:]]*name|player[[:space:]]*name|^name$|display[[:space:]]*name)' AND player_name IS NULL THEN
        player_name := left(answer_text, 80);
      ELSIF label_key ~ '(in[-[:space:]]?game|ign|game[[:space:]]*name|pes[[:space:]]*name|efootball)' AND in_game IS NULL THEN
        in_game := left(answer_text, 80);
      ELSIF label_key ~ '(game[[:space:]]*id|\\buid\\b|player[[:space:]]*id|konami)' AND game_id IS NULL THEN
        game_id := left(answer_text, 80);
      ELSE
        IF char_length(answer_text) <= 80 THEN
          other := other || jsonb_build_object(field_elem->>'label', left(answer_text, 80));
        END IF;
      END IF;
    END LOOP;

    pay := CASE WHEN rec.payment_status = 'paid' THEN 'Paid' ELSE 'Unpaid' END;

    result := result || jsonb_build_array(jsonb_build_object(
      'id', rec.id,
      'player_name', coalesce(player_name, profile_name, 'Player'),
      'in_game_name', coalesce(in_game, '—'),
      'game_id', coalesce(game_id, '—'),
      'avatar_url', avatar,
      'other', other,
      'payment_status', pay,
      'submitted_at', rec.submitted_at
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'form', jsonb_build_object(
      'id', form_row.id,
      'title', form_row.title,
      'event_name', form_row.event_name,
      'description', form_row.description,
      'cover_image', form_row.cover_image,
      'registration_fee', coalesce(form_row.registration_fee, 0),
      'registration_count', form_row.registration_count,
      'organizer_id', form_row.organizer_id
    ),
    'participants', result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_insert_form_submission(
  p_form_id uuid,
  p_email text,
  p_answers jsonb,
  p_payment_status text DEFAULT 'unpaid'
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.forms;
  sid uuid;
  email_norm text;
BEGIN
  SELECT * INTO form_row FROM public.forms WHERE id = p_form_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Form not found'; END IF;
  IF NOT public.can_manage_form(p_form_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;

  email_norm := lower(trim(coalesce(p_email, '')));
  IF email_norm = '' OR email_norm !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;

  IF p_payment_status IS NULL OR p_payment_status NOT IN ('unpaid', 'paid', 'pending') THEN
    p_payment_status := 'unpaid';
  END IF;

  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status)
  VALUES (p_form_id, NULL, email_norm, coalesce(p_answers, '{}'::jsonb), 'pending', p_payment_status)
  RETURNING id INTO sid;

  UPDATE public.forms SET registration_count = registration_count + 1 WHERE id = p_form_id;
  RETURN sid;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) TO authenticated;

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
