-- ============================================================
-- NepARENA Forms — ONE-SHOT bootstrap (idempotent)
-- Run this alone in Supabase SQL Editor (Production).
-- Safe if some tables already exist. Does not drop data.
-- ============================================================

BEGIN;

-- ── 0) Organizers (missing on some projects) ─────────────────
CREATE TABLE IF NOT EXISTS public.organizers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  tagline text DEFAULT '',
  description text DEFAULT '',
  logo_url text,
  banner_url text,
  contact_email text,
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('pending', 'active', 'suspended')),
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS organizers_slug_idx ON public.organizers (slug);
CREATE INDEX IF NOT EXISTS organizers_owner_idx ON public.organizers (owner_user_id);

CREATE TABLE IF NOT EXISTS public.organizer_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'moderator'
    CHECK (role IN ('owner', 'admin', 'moderator')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organizer_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.organizer_followers (
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organizer_id, user_id)
);

INSERT INTO public.organizers (slug, name, tagline, description, status, is_verified)
VALUES (
  'efootball-nepal',
  'eFootball Nepal',
  'Competitive eFootball in Nepal',
  'Tournaments and community for Nepal.',
  'active',
  true
)
ON CONFLICT (slug) DO NOTHING;

-- ── 1) Forms tables ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 150),
  cover_image text NOT NULL DEFAULT '',
  payment_qr_url text NOT NULL DEFAULT '',
  registration_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (registration_fee >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  start_date timestamptz,
  end_date timestamptz,
  max_registrations integer CHECK (max_registrations IS NULL OR max_registrations BETWEEN 1 AND 100000),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  registration_count integer NOT NULL DEFAULT 0 CHECK (registration_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS cover_image text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS event_name text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text NOT NULL DEFAULT '',
  submission_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  payment_status text NOT NULL DEFAULT 'unpaid',
  submitted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS user_email text NOT NULL DEFAULT '';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS submission_data jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

DO $$ BEGIN
  ALTER TABLE public.form_submissions DROP CONSTRAINT IF EXISTS form_submissions_payment_status_check;
  ALTER TABLE public.form_submissions
    ADD CONSTRAINT form_submissions_payment_status_check
    CHECK (payment_status IN ('unpaid', 'paid', 'pending'));
EXCEPTION WHEN others THEN NULL;
END $$;

UPDATE public.form_submissions SET payment_status = 'unpaid' WHERE payment_status IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_user_uidx
  ON public.form_submissions (form_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS form_submissions_form_idx
  ON public.form_submissions (form_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS forms_organizer_idx
  ON public.forms (organizer_id, created_at DESC);

-- ── 2) Grants + RLS ──────────────────────────────────────────
GRANT SELECT ON public.forms TO anon, authenticated;
GRANT ALL ON public.forms TO service_role;
GRANT SELECT ON public.form_submissions TO authenticated;
GRANT SELECT, DELETE ON public.form_submissions TO authenticated;
GRANT UPDATE (status, payment_status, submission_data, user_email) ON public.form_submissions TO authenticated;
GRANT ALL ON public.form_submissions TO service_role;
GRANT SELECT ON public.organizers TO anon, authenticated;

ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizers ENABLE ROW LEVEL SECURITY;

-- ── 3) Helpers ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.organizers
      WHERE id = p_org AND owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.organizer_members
      WHERE organizer_id = p_org
        AND user_id = auth.uid()
        AND role IN ('owner', 'admin', 'moderator')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_form(p_form_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id = p_form_id
      AND public.can_manage_registration_forms(f.organizer_id)
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed'));

DROP POLICY IF EXISTS forms_own_drafts ON public.forms;
CREATE POLICY forms_own_drafts ON public.forms
  FOR SELECT TO authenticated
  USING (status = 'draft' AND public.can_manage_registration_forms(organizer_id));

DROP POLICY IF EXISTS forms_manage ON public.forms;
CREATE POLICY forms_manage ON public.forms
  FOR ALL TO authenticated
  USING (public.can_manage_registration_forms(organizer_id))
  WITH CHECK (public.can_manage_registration_forms(organizer_id));

DROP POLICY IF EXISTS submissions_read ON public.form_submissions;
CREATE POLICY submissions_read ON public.form_submissions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.can_manage_form(form_id));

DROP POLICY IF EXISTS submissions_update ON public.form_submissions;
CREATE POLICY submissions_update ON public.form_submissions
  FOR UPDATE TO authenticated
  USING (public.can_manage_form(form_id))
  WITH CHECK (public.can_manage_form(form_id));

DROP POLICY IF EXISTS submissions_delete ON public.form_submissions;
CREATE POLICY submissions_delete ON public.form_submissions
  FOR DELETE TO authenticated
  USING (public.can_manage_form(form_id));

DROP POLICY IF EXISTS organizers_public_read ON public.organizers;
CREATE POLICY organizers_public_read ON public.organizers
  FOR SELECT TO anon, authenticated
  USING (status = 'active');

-- ── 4) Public participants list ──────────────────────────────
CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  frm public.forms%ROWTYPE;
  rec record;
  out_arr jsonb := '[]'::jsonb;
  sn int := 0;
  player_name text;
  in_game text;
  game_id text;
  details text;
  pay text;
  profile_url text;
  k text;
  v text;
BEGIN
  SELECT * INTO frm FROM public.forms WHERE id = p_form_id;
  IF frm.id IS NULL THEN
    RAISE EXCEPTION 'Form not found';
  END IF;
  IF frm.status NOT IN ('active', 'closed') THEN
    RAISE EXCEPTION 'Form is not public';
  END IF;

  FOR rec IN
    SELECT fs.id, fs.user_id, fs.submission_data, fs.payment_status, fs.submitted_at
    FROM public.form_submissions fs
    WHERE fs.form_id = p_form_id
    ORDER BY fs.submitted_at ASC
  LOOP
    sn := sn + 1;
    player_name := NULL;
    in_game := NULL;
    game_id := NULL;
    details := NULL;
    profile_url := NULL;

    IF rec.user_id IS NOT NULL THEN
      SELECT avatar_url INTO profile_url FROM public.profiles WHERE id = rec.user_id;
    END IF;

    IF rec.submission_data IS NOT NULL AND jsonb_typeof(rec.submission_data) = 'object' THEN
      FOR k, v IN SELECT key, value FROM jsonb_each_text(rec.submission_data)
      LOOP
        IF player_name IS NULL AND k ~* '(player.?name|full.?name|^name$)' AND length(trim(v)) > 0 THEN
          player_name := left(trim(v), 80);
        ELSIF in_game IS NULL AND k ~* '(in.?game|ign|game.?name|username)' AND length(trim(v)) > 0 THEN
          in_game := left(trim(v), 80);
        ELSIF game_id IS NULL AND k ~* '(game.?id|uid|player.?id)' AND length(trim(v)) > 0 THEN
          game_id := left(trim(v), 80);
        ELSIF details IS NULL
          AND k !~* '(email|phone|mobile|whatsapp|payment|screenshot|ss|slip|receipt|qr|password)'
          AND length(trim(v)) > 0 AND length(trim(v)) < 120
          AND trim(v) !~* '^https?://'
        THEN
          details := left(trim(v), 80);
        END IF;
      END LOOP;
    END IF;

    IF player_name IS NULL THEN
      player_name := 'Player ' || sn::text;
    END IF;

    pay := CASE WHEN lower(coalesce(rec.payment_status, 'unpaid')) = 'paid' THEN 'Paid' ELSE 'Unpaid' END;

    out_arr := out_arr || jsonb_build_array(jsonb_build_object(
      'sn', sn,
      'profile', profile_url,
      'player_name', player_name,
      'in_game_name', in_game,
      'game_id', game_id,
      'public_details', details,
      'payment_status', pay
    ));
  END LOOP;

  RETURN out_arr;
END;
$$;

REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

-- ── 5) Payment status RPC ────────────────────────────────────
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
GRANT EXECUTE ON FUNCTION public.set_submission_payment_status(uuid, text) TO authenticated, service_role;

-- ── 6) Admin manual insert ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_insert_form_submission(
  p_form_id uuid,
  p_email text,
  p_answers jsonb DEFAULT '{}'::jsonb,
  p_payment_status text DEFAULT 'unpaid'
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sid uuid;
  email_norm text;
BEGIN
  IF NOT public.can_manage_form(p_form_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  email_norm := lower(trim(coalesce(p_email, '')));
  IF email_norm = '' THEN
    email_norm := 'manual+' || gen_random_uuid()::text || '@local';
  END IF;
  IF p_payment_status IS NULL OR p_payment_status NOT IN ('unpaid', 'paid', 'pending') THEN
    p_payment_status := 'unpaid';
  END IF;
  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status)
  VALUES (p_form_id, NULL, email_norm, coalesce(p_answers, '{}'::jsonb), 'pending', p_payment_status)
  RETURNING id INTO sid;
  UPDATE public.forms SET registration_count = coalesce(registration_count, 0) + 1 WHERE id = p_form_id;
  RETURN sid;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) TO authenticated, service_role;

-- ── 7) Storage buckets (safe) ────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('uploads', 'uploads', true, 5242880, ARRAY['image/png','image/jpeg','image/webp','image/gif','application/pdf']),
  ('form-uploads', 'form-uploads', false, 5242880, ARRAY['image/png','image/jpeg','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = COALESCE(storage.buckets.file_size_limit, EXCLUDED.file_size_limit);

DROP POLICY IF EXISTS uploads_public_read ON storage.objects;
CREATE POLICY uploads_public_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'uploads');

DROP POLICY IF EXISTS uploads_auth_insert ON storage.objects;
CREATE POLICY uploads_auth_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'uploads');

DROP POLICY IF EXISTS uploads_auth_update ON storage.objects;
CREATE POLICY uploads_auth_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'uploads');

DROP POLICY IF EXISTS form_upload_insert ON storage.objects;
CREATE POLICY form_upload_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'form-uploads');

DROP POLICY IF EXISTS form_upload_read ON storage.objects;
CREATE POLICY form_upload_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'form-uploads');

COMMIT;

SELECT 'organizers' AS tbl, count(*) FROM public.organizers
UNION ALL SELECT 'forms', count(*) FROM public.forms
UNION ALL SELECT 'form_submissions', count(*) FROM public.form_submissions;
