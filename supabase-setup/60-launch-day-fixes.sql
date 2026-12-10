-- ================================================
-- 60: Launch-day fixes for NepARENA
-- Run once in Supabase SQL Editor (Production)
-- Safe to re-run.
-- ================================================
BEGIN;

-- 1) Tournament organizer scoping ------------------------------------------------
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL;

UPDATE public.tournaments t
SET organizer_id = o.id
FROM public.organizers o
WHERE t.organizer_id IS NULL
  AND o.slug = 'efootball-nepal';

CREATE INDEX IF NOT EXISTS tournaments_organizer_idx
  ON public.tournaments(organizer_id);

CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) IN (
    'aashish46ak@gmail.com',
    'baralk851@gmail.com'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_organizer_staff(p_organizer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND p_organizer_id IS NOT NULL
    AND (
      public.is_platform_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.organizers o
        WHERE o.id = p_organizer_id AND o.owner_user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.organizer_members m
        WHERE m.organizer_id = p_organizer_id
          AND m.user_id = auth.uid()
          AND m.role IN ('owner', 'admin', 'moderator')
      )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_organizer_staff(uuid) TO authenticated;

ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tournaments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.tournaments TO authenticated;
GRANT ALL ON public.tournaments TO service_role;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'tournaments'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tournaments', r.policyname);
  END LOOP;
END $$;

CREATE POLICY tournaments_select_public
  ON public.tournaments FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY tournaments_insert_staff
  ON public.tournaments FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id IS NOT NULL
    AND public.is_organizer_staff(organizer_id)
  );

CREATE POLICY tournaments_update_staff
  ON public.tournaments FOR UPDATE TO authenticated
  USING (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));

CREATE POLICY tournaments_delete_admin
  ON public.tournaments FOR DELETE TO authenticated
  USING (
    organizer_id IS NOT NULL
    AND (
      public.is_platform_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.organizers o
        WHERE o.id = organizer_id AND o.owner_user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.organizer_members m
        WHERE m.organizer_id = organizer_id
          AND m.user_id = auth.uid()
          AND m.role IN ('owner', 'admin')
      )
    )
  );

-- 2) Public participants RPC ------------------------------------------------------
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
  ON public.form_submissions(form_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.forms%ROWTYPE;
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
  SELECT * INTO form_row
  FROM public.forms
  WHERE id = p_form_id
    AND status IN ('active', 'closed');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Form not found';
  END IF;

  FOR rec IN
    SELECT fs.id, fs.user_id, fs.submission_data, fs.payment_status, fs.submitted_at
    FROM public.form_submissions fs
    WHERE fs.form_id = p_form_id
      AND coalesce(fs.status, 'pending') <> 'rejected'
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
      FROM public.profiles pm
      WHERE pm.id = rec.user_id;
    END IF;

    FOR field_elem IN
      SELECT value FROM jsonb_array_elements(coalesce(form_row.fields, '[]'::jsonb))
    LOOP
      IF NOT coalesce((field_elem->>'visible')::boolean, true) THEN CONTINUE; END IF;
      IF field_elem->>'field_type' IN ('heading', 'info', 'file', 'image', 'email', 'phone') THEN CONTINUE; END IF;

      label_key := lower(coalesce(field_elem->>'label', ''));
      answer_text := rec.submission_data ->> (field_elem->>'id');
      IF answer_text IS NULL OR btrim(answer_text) = '' OR answer_text = 'null' THEN CONTINUE; END IF;

      IF label_key ~ '(full[[:space:]]*name|player[[:space:]]*name|^name$|display[[:space:]]*name)' AND player_name IS NULL THEN
        player_name := left(answer_text, 80);
      ELSIF label_key ~ '(in[-[:space:]]?game|ign|game[[:space:]]*name|pes[[:space:]]*name|efootball)' AND in_game IS NULL THEN
        in_game := left(answer_text, 80);
      ELSIF label_key ~ '(game[[:space:]]*id|\buid\b|player[[:space:]]*id|konami)' AND game_id IS NULL THEN
        game_id := left(answer_text, 80);
      ELSE
        IF char_length(answer_text) <= 80 THEN
          other := other || jsonb_build_object(coalesce(field_elem->>'label', 'Detail'), left(answer_text, 80));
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
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
