-- ============================================================================
-- NepARENA — 60 · strict multi-organizer isolation, forms duplicate guard,
-- manual payment approval, public participant RPC + storage tenancy.
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 59.
-- Does NOT delete data. Normalises legacy payment rows to 'pending'.
-- ============================================================================
BEGIN;

-- ── 0) Columns we rely on ───────────────────────────────────────────────────
ALTER TABLE public.organizers
  ADD COLUMN IF NOT EXISTS tagline text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS banner_url text,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS primary_color text,
  ADD COLUMN IF NOT EXISTS secondary_color text,
  ADD COLUMN IF NOT EXISTS theme_id text DEFAULT 'black-silver',
  ADD COLUMN IF NOT EXISTS primary_game text,
  ADD COLUMN IF NOT EXISTS is_verified boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS owner_user_id uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

-- Payment defaults to Pending; only an organizer/admin may mark Paid.
UPDATE public.form_submissions
  SET payment_status = 'pending'
  WHERE payment_status IS NULL OR payment_status = 'unpaid';

ALTER TABLE public.form_submissions ALTER COLUMN payment_status SET DEFAULT 'pending';

DO $$ BEGIN
  ALTER TABLE public.form_submissions DROP CONSTRAINT IF EXISTS form_submissions_payment_status_check;
  ALTER TABLE public.form_submissions
    ADD CONSTRAINT form_submissions_payment_status_check
    CHECK (payment_status IN ('pending', 'unpaid', 'paid'));
EXCEPTION WHEN others THEN NULL;
END $$;

-- ── 1) Tenancy helpers ──────────────────────────────────────────────────────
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

CREATE OR REPLACE FUNCTION public.is_organizer_admin(p_organizer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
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
          AND m.role IN ('owner', 'admin')
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_organizer_staff(p_organizer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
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

-- Members of the same organizer (all roles) — used to scope joins/reads.
CREATE OR REPLACE FUNCTION public.is_organizer_member(p_organizer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND p_organizer_id IS NOT NULL
    AND (
      public.is_platform_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.organizers o
        WHERE o.id = p_organizer_id AND o.owner_user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.organizer_members m
        WHERE m.organizer_id = p_organizer_id AND m.user_id = auth.uid()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_platform_super_admin()
    OR public.is_organizer_staff(p_org)
  );
$$;

-- DROP first: Postgres rejects CREATE OR REPLACE when an existing function
-- (migrations 50/51/57/58, any parameter name) would be renamed — error
-- 42P13 "cannot change name of input parameter". CASCADE also drops the
-- dependent policies (submissions_* / form_upload_read), which are
-- recreated later in this same file (sections 4 and 8).
DROP FUNCTION IF EXISTS public.can_manage_form(uuid) CASCADE;
CREATE OR REPLACE FUNCTION public.can_manage_form(p_form uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id = p_form
      AND public.can_manage_registration_forms(f.organizer_id)
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_organizer_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_organizer_staff(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_organizer_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_organizer_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_organizer_staff(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_organizer_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

-- ── 2) Organizer branding RPC (ownership-checked, never auto-creates) ──────
DROP FUNCTION IF EXISTS public.admin_save_organizer_theme(text, text, text, text, text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.admin_save_organizer_theme(
  p_slug text,
  p_name text,
  p_tagline text,
  p_description text,
  p_logo_url text,
  p_banner_url text,
  p_theme_id text,
  p_primary_color text,
  p_secondary_color text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.organizers WHERE slug = p_slug;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Organizer not found';
  END IF;

  IF NOT (public.is_platform_super_admin() OR public.is_organizer_admin(v_id)) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  UPDATE public.organizers
  SET
    name = coalesce(nullif(trim(p_name), ''), name),
    tagline = p_tagline,
    description = p_description,
    logo_url = p_logo_url,
    banner_url = p_banner_url,
    theme_id = coalesce(nullif(p_theme_id, ''), theme_id),
    primary_color = p_primary_color,
    secondary_color = p_secondary_color,
    updated_at = now()
  WHERE id = v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_organizer_theme(
  text, text, text, text, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_organizer_theme(
  text, text, text, text, text, text, text, text, text
) TO authenticated, service_role;

-- ── 3) Organizers RLS ───────────────────────────────────────────────────────
ALTER TABLE public.organizers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active organizers" ON public.organizers;
CREATE POLICY "Public can read active organizers"
  ON public.organizers FOR SELECT
  TO anon, authenticated
  USING (
    status = 'active'
    OR public.is_platform_super_admin()
    OR owner_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organizer_members m
      WHERE m.organizer_id = id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "org_update_own" ON public.organizers;
CREATE POLICY "org_update_own"
  ON public.organizers FOR UPDATE
  TO authenticated
  USING (public.is_organizer_admin(id))
  WITH CHECK (public.is_organizer_admin(id));

DROP POLICY IF EXISTS "org_insert_self_or_super" ON public.organizers;
CREATE POLICY "org_insert_self_or_super"
  ON public.organizers FOR INSERT
  TO authenticated
  WITH CHECK (public.is_platform_super_admin() OR owner_user_id = auth.uid());

DROP POLICY IF EXISTS "org_delete_super" ON public.organizers;
CREATE POLICY "org_delete_super"
  ON public.organizers FOR DELETE
  TO authenticated
  USING (public.is_platform_super_admin());

-- ── 4) Organizer membership RLS + public team RPC ──────────────────────────
ALTER TABLE public.organizer_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read organizer members" ON public.organizer_members;
DROP POLICY IF EXISTS "Users read own organizer membership" ON public.organizer_members;
DROP POLICY IF EXISTS "org_members_read" ON public.organizer_members;
DROP POLICY IF EXISTS "org_members_admin_write" ON public.organizer_members;
DROP POLICY IF EXISTS "org_members_admin_update" ON public.organizer_members;
DROP POLICY IF EXISTS "org_members_admin_delete" ON public.organizer_members;

CREATE POLICY "org_members_read"
  ON public.organizer_members FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_organizer_staff(organizer_id)
  );

CREATE POLICY "org_members_admin_write"
  ON public.organizer_members FOR INSERT
  TO authenticated
  WITH CHECK (public.is_organizer_admin(organizer_id));

CREATE POLICY "org_members_admin_update"
  ON public.organizer_members FOR UPDATE
  TO authenticated
  USING (public.is_organizer_admin(organizer_id))
  WITH CHECK (public.is_organizer_admin(organizer_id));

CREATE POLICY "org_members_admin_delete"
  ON public.organizer_members FOR DELETE
  TO authenticated
  USING (
    public.is_organizer_admin(organizer_id)
    OR user_id = auth.uid() -- leaving a team yourself
  );

-- Public team card (only safe profile fields, no emails / ids beyond user id).
CREATE OR REPLACE FUNCTION public.list_organizer_team(p_organizer_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id', m.user_id,
        'role', m.role,
        'username', p.username,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url
      )
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.created_at
    ),
    '[]'::jsonb
  )
  FROM public.organizer_members m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.organizer_id = p_organizer_id
    AND EXISTS (
      SELECT 1 FROM public.organizers o
      WHERE o.id = p_organizer_id AND o.status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.list_organizer_team(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_organizer_team(uuid) TO anon, authenticated, service_role;

-- ── 5) Forms + submissions RLS ─────────────────────────────────────────────
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.forms TO anon, authenticated;
GRANT SELECT ON public.organizers TO anon, authenticated;

DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed'));

DROP POLICY IF EXISTS forms_own_drafts ON public.forms;
CREATE POLICY forms_own_drafts ON public.forms
  FOR SELECT TO authenticated
  USING (public.can_manage_registration_forms(organizer_id));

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

REVOKE INSERT ON public.form_submissions FROM anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.form_submissions TO authenticated;

-- ── 6) Duplicate guard + payment enforcement ───────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_user_uidx
  ON public.form_submissions (form_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_submission_payment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Participants can only create Pending rows. Only organizer/admin may
    -- insert an already-Paid row (manual entry).
    IF NEW.payment_status IS DISTINCT FROM 'pending'
       AND NOT public.can_manage_form(NEW.form_id) THEN
      NEW.payment_status := 'pending';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status
     AND NOT public.can_manage_form(NEW.form_id) THEN
    RAISE EXCEPTION 'Only the organizer can change payment status';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_submission_payment_status ON public.form_submissions;
CREATE TRIGGER trg_enforce_submission_payment_status
  BEFORE INSERT OR UPDATE ON public.form_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_submission_payment_status();

-- Recreate submit RPC: explicit Pending payment + clean duplicate message.
DROP FUNCTION IF EXISTS public.submit_registration_form(uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.submit_registration_form(
  p_form_id uuid,
  p_answers jsonb,
  p_email text DEFAULT ''
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.forms;
  field_elem jsonb;
  answer_val jsonb;
  answer_text text;
  user_email text;
  submission_id uuid;
  num_val numeric;
  choice_elem jsonb;
BEGIN
  SELECT * INTO form_row FROM public.forms WHERE id = p_form_id FOR UPDATE;

  IF NOT FOUND
     OR form_row.status <> 'active'
     OR (form_row.start_date IS NOT NULL AND now() < form_row.start_date)
     OR (form_row.end_date IS NOT NULL AND now() >= form_row.end_date)
     OR (form_row.max_registrations IS NOT NULL AND form_row.registration_count >= form_row.max_registrations)
  THEN
    RAISE EXCEPTION 'Registration is closed';
  END IF;

  IF coalesce((form_row.settings->>'login_required')::boolean, false) AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in to register';
  END IF;

  user_email := lower(trim(
    CASE WHEN auth.uid() IS NOT NULL THEN coalesce(auth.jwt()->>'email', p_email) ELSE p_email END
  ));

  IF user_email IS NULL OR char_length(user_email) > 255
     OR user_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;

  IF NOT coalesce((form_row.settings->>'multiple_submissions')::boolean, false)
     AND EXISTS (
       SELECT 1 FROM public.form_submissions fs
       WHERE fs.form_id = p_form_id
         AND (lower(fs.user_email) = user_email OR (auth.uid() IS NOT NULL AND fs.user_id = auth.uid()))
     )
  THEN
    RAISE EXCEPTION 'You have already registered for this form';
  END IF;

  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text) > 600000 THEN
    RAISE EXCEPTION 'Invalid answers';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_answers) AS key_name
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(form_row.fields) AS field_row
      WHERE field_row->>'id' = key_name
        AND (field_row->>'visible')::boolean
        AND field_row->>'field_type' NOT IN ('heading', 'info')
    )
  ) THEN
    RAISE EXCEPTION 'Unknown field';
  END IF;

  FOR field_elem IN SELECT value FROM jsonb_array_elements(form_row.fields)
  LOOP
    IF NOT (field_elem->>'visible')::boolean OR field_elem->>'field_type' IN ('heading', 'info') THEN
      CONTINUE;
    END IF;

    answer_val := p_answers -> (field_elem->>'id');
    answer_text := answer_val #>> '{}';

    IF answer_val IS NULL OR answer_val = 'null'::jsonb OR answer_text = '' OR answer_val = '[]'::jsonb THEN
      IF coalesce((field_elem->>'required')::boolean, false) THEN
        RAISE EXCEPTION '% is required', field_elem->>'label';
      END IF;
      CONTINUE;
    END IF;

    IF field_elem->>'field_type' = 'number' THEN
      IF jsonb_typeof(answer_val) NOT IN ('number', 'string') THEN RAISE EXCEPTION 'Invalid number'; END IF;
      BEGIN num_val := answer_text::numeric; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid number'; END;
      IF (field_elem->>'min_number') IS NOT NULL AND field_elem->>'min_number' <> '' AND num_val < (field_elem->>'min_number')::numeric THEN
        RAISE EXCEPTION 'Number outside allowed range';
      END IF;
      IF (field_elem->>'max_number') IS NOT NULL AND field_elem->>'max_number' <> '' AND num_val > (field_elem->>'max_number')::numeric THEN
        RAISE EXCEPTION 'Number outside allowed range';
      END IF;

    ELSIF field_elem->>'field_type' = 'yes_no' THEN
      IF jsonb_typeof(answer_val) <> 'boolean' THEN RAISE EXCEPTION 'Invalid yes/no answer'; END IF;

    ELSIF field_elem->>'field_type' = 'checkboxes' THEN
      IF jsonb_typeof(answer_val) <> 'array' OR jsonb_array_length(answer_val) > 100 THEN RAISE EXCEPTION 'Invalid selections'; END IF;
      FOR choice_elem IN SELECT value FROM jsonb_array_elements(answer_val) LOOP
        IF NOT (field_elem->'options' @> jsonb_build_array(choice_elem)) THEN RAISE EXCEPTION 'Invalid option'; END IF;
      END LOOP;

    ELSE
      IF jsonb_typeof(answer_val) <> 'string'
         OR char_length(answer_text) > coalesce(nullif(field_elem->>'max_length','')::integer, 10000)
         OR char_length(answer_text) < coalesce(nullif(field_elem->>'min_length','')::integer, 0)
      THEN RAISE EXCEPTION 'Invalid answer length'; END IF;

      IF field_elem->>'field_type' = 'email'
         AND (char_length(answer_text) > 255 OR answer_text !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
      THEN RAISE EXCEPTION 'Invalid email'; END IF;

      IF field_elem->>'field_type' = 'phone' AND answer_text !~ '^\+?[0-9 ()-]{7,25}$' THEN
        RAISE EXCEPTION 'Invalid phone';
      END IF;

      IF field_elem->>'field_type' = 'url' AND answer_text !~ '^https?://[^[:space:]]+$' THEN
        RAISE EXCEPTION 'Invalid URL';
      END IF;

      IF field_elem->>'field_type' = 'date' THEN
        IF answer_text !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Invalid date'; END IF;
        PERFORM answer_text::date;
      END IF;

      IF field_elem->>'field_type' IN ('select', 'radio')
         AND NOT (field_elem->'options' @> jsonb_build_array(answer_text))
      THEN RAISE EXCEPTION 'Invalid option'; END IF;

      IF field_elem->>'field_type' IN ('file', 'image') THEN
        IF auth.uid() IS NULL
           OR answer_text !~ ('^' || auth.uid()::text || '/' || p_form_id::text || '/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$')
           OR NOT EXISTS (
             SELECT 1 FROM storage.objects so
             WHERE so.bucket_id = 'form-uploads' AND so.name = answer_text
               AND coalesce((so.metadata->>'size')::bigint, 0) <= 5242880
               AND so.metadata->>'mimetype' IN ('application/pdf','image/png','image/jpeg','image/webp')
           )
        THEN RAISE EXCEPTION 'Invalid attachment — sign in and upload again'; END IF;
        IF field_elem->>'field_type' = 'image' AND answer_text ~ '\.pdf$' THEN
          RAISE EXCEPTION 'Image required';
        END IF;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status)
  VALUES (p_form_id, auth.uid(), user_email, p_answers, 'pending', 'pending')
  RETURNING id INTO submission_id;

  UPDATE public.forms SET registration_count = registration_count + 1 WHERE id = p_form_id;
  RETURN submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_registration_form(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_registration_form(uuid, jsonb, text) TO anon, authenticated, service_role;

-- Organizer-only payment approval RPC.
DROP FUNCTION IF EXISTS public.set_submission_payment_status(uuid, text);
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
  IF p_payment_status NOT IN ('pending', 'paid', 'unpaid') THEN
    RAISE EXCEPTION 'Invalid payment status';
  END IF;
  SELECT form_id INTO fid FROM public.form_submissions WHERE id = p_submission_id;
  IF fid IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF NOT public.can_manage_form(fid) THEN
    RAISE EXCEPTION 'Only the organizer can change payment status';
  END IF;
  UPDATE public.form_submissions
    SET payment_status = CASE WHEN p_payment_status = 'unpaid' THEN 'pending' ELSE p_payment_status END
    WHERE id = p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_submission_payment_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_submission_payment_status(uuid, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_insert_form_submission(uuid, text, jsonb, text);
CREATE OR REPLACE FUNCTION public.admin_insert_form_submission(
  p_form_id uuid,
  p_email text,
  p_answers jsonb DEFAULT '{}'::jsonb,
  p_payment_status text DEFAULT 'pending'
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
  IF p_payment_status IS NULL OR p_payment_status NOT IN ('pending', 'paid', 'unpaid') THEN
    p_payment_status := 'pending';
  END IF;
  p_payment_status := CASE WHEN p_payment_status = 'unpaid' THEN 'pending' ELSE p_payment_status END;

  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status)
  VALUES (p_form_id, NULL, email_norm, coalesce(p_answers, '{}'::jsonb), 'pending', p_payment_status)
  RETURNING id INTO sid;
  UPDATE public.forms SET registration_count = coalesce(registration_count, 0) + 1 WHERE id = p_form_id;
  RETURN sid;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) TO authenticated, service_role;

-- ── 7) Public participant list (returns { form, participants }) ────────────
DROP FUNCTION IF EXISTS public.list_public_form_participants(uuid);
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

    pay := CASE WHEN lower(coalesce(rec.payment_status, 'pending')) = 'paid' THEN 'Paid' ELSE 'Unpaid' END;

    out_arr := out_arr || jsonb_build_array(jsonb_build_object(
      'id', rec.id,
      'user_id', rec.user_id,
      'player_name', player_name,
      'in_game_name', in_game,
      'game_id', game_id,
      'other', jsonb_build_object('details', details),
      'avatar_url', profile_url,
      'payment_status', pay,
      'submitted_at', rec.submitted_at
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'form', jsonb_build_object(
      'id', frm.id,
      'title', frm.title,
      'event_name', frm.event_name,
      'description', frm.description,
      'cover_image', frm.cover_image,
      'registration_fee', frm.registration_fee,
      'registration_count', frm.registration_count,
      'organizer_id', frm.organizer_id
    ),
    'participants', out_arr
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

-- ── 8) Tournaments / history re-assert tenancy ─────────────────────────────
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tournaments_select_public" ON public.tournaments;
DROP POLICY IF EXISTS "tournaments_insert_staff" ON public.tournaments;
DROP POLICY IF EXISTS "tournaments_update_staff" ON public.tournaments;
DROP POLICY IF EXISTS "tournaments_delete_staff" ON public.tournaments;

CREATE POLICY "tournaments_select_public"
  ON public.tournaments FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "tournaments_insert_staff"
  ON public.tournaments FOR INSERT
  TO authenticated
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));

CREATE POLICY "tournaments_update_staff"
  ON public.tournaments FOR UPDATE
  TO authenticated
  USING (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));

CREATE POLICY "tournaments_delete_staff"
  ON public.tournaments FOR DELETE
  TO authenticated
  USING (organizer_id IS NOT NULL AND public.is_organizer_admin(organizer_id));

ALTER TABLE public.tournament_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "th_staff_write" ON public.tournament_history;
DROP POLICY IF EXISTS "th_staff_update" ON public.tournament_history;
DROP POLICY IF EXISTS "th_staff_delete" ON public.tournament_history;

CREATE POLICY "th_staff_write"
  ON public.tournament_history FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
    OR (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  );

CREATE POLICY "th_staff_update"
  ON public.tournament_history FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_super_admin()
    OR (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  );

CREATE POLICY "th_staff_delete"
  ON public.tournament_history FOR DELETE
  TO authenticated
  USING (
    public.is_platform_super_admin()
    OR (organizer_id IS NOT NULL AND public.is_organizer_admin(organizer_id))
  );

-- ── 9) Storage tenancy ─────────────────────────────────────────────────────
-- form-uploads layout:
--   <auth.uid>/<form_id>/<file>     participant attachments (private)
--   forms/<organizer_id>/<file>     organizer branding (payment QR)
DROP POLICY IF EXISTS form_upload_insert ON storage.objects;
DROP POLICY IF EXISTS form_upload_read ON storage.objects;
DROP POLICY IF EXISTS form_upload_delete ON storage.objects;
DROP POLICY IF EXISTS uploads_auth_insert ON storage.objects;
DROP POLICY IF EXISTS uploads_auth_update ON storage.objects;
DROP POLICY IF EXISTS uploads_auth_delete ON storage.objects;

CREATE POLICY form_upload_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'form-uploads'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR (
        (storage.foldername(name))[1] = 'forms'
        AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.is_organizer_admin(((storage.foldername(name))[2])::uuid)
      )
    )
  );

CREATE POLICY form_upload_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'form-uploads'
    AND (
      owner = auth.uid()
      OR (
        (storage.foldername(name))[1] = 'forms'
        AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.is_organizer_admin(((storage.foldername(name))[2])::uuid)
      )
      OR (
        (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.can_manage_form(((storage.foldername(name))[2])::uuid)
      )
    )
  );

CREATE POLICY form_upload_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'form-uploads'
    AND (
      owner = auth.uid()
      OR (
        (storage.foldername(name))[1] = 'forms'
        AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.is_organizer_admin(((storage.foldername(name))[2])::uuid)
      )
    )
  );

CREATE POLICY uploads_auth_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'uploads'
    AND (owner = auth.uid() OR owner IS NULL)
  );

CREATE POLICY uploads_auth_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'uploads' AND owner = auth.uid())
  WITH CHECK (bucket_id = 'uploads' AND owner = auth.uid());

CREATE POLICY uploads_auth_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'uploads' AND owner = auth.uid());

-- ── 10) Realtime for live dashboard updates ────────────────────────────────
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.form_submissions;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.forms;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
END $$;

COMMIT;

SELECT 'organizers' AS tbl, count(*) FROM public.organizers
UNION ALL SELECT 'forms', count(*) FROM public.forms
UNION ALL SELECT 'form_submissions', count(*) FROM public.form_submissions;
