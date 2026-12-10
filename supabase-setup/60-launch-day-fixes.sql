-- ================================================
-- 60: Launch-day database fixes for NepARENA
-- Run in the Supabase SQL Editor for the project used by the app.
-- Safe to re-run; creates only the tables needed by the tournament/form fixes.
-- ================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Bootstrap the feature's prerequisites on a new/incomplete database. This is
-- intentionally not a replacement for the complete ordered setup in README.md.
DO $$ BEGIN
  CREATE TYPE public.tournament_status AS ENUM ('upcoming','registration_open','ongoing','completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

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
  status text NOT NULL DEFAULT 'active',
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organizer_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'moderator' CHECK (role IN ('owner','admin','moderator')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organizer_id, user_id)
);

INSERT INTO public.organizers (slug, name, tagline, description, status, is_verified)
VALUES ('efootball-nepal', 'eFootball Nepal', 'Competitive eFootball in Nepal', 'Tournaments and community for Nepal.', 'active', true)
ON CONFLICT (slug) DO NOTHING;

-- Restore the known platform owner membership if the database was bootstrapped
-- without it. This does not grant access to any other account.
INSERT INTO public.organizer_members (organizer_id, user_id, role)
SELECT o.id, u.id, 'owner'
FROM public.organizers o
JOIN auth.users u ON lower(u.email) = 'aashish46ak@gmail.com'
WHERE o.slug = 'efootball-nepal'
ON CONFLICT (organizer_id, user_id) DO UPDATE SET role = 'owner';

CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  banner_url text,
  status public.tournament_status NOT NULL DEFAULT 'upcoming',
  registration_open boolean NOT NULL DEFAULT false,
  prize_pool text,
  participants_count integer NOT NULL DEFAULT 0,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Add columns used by current NepARENA code when an older partial table exists.
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_players integer,
  ADD COLUMN IF NOT EXISTS bracket_type text NOT NULL DEFAULT 'round_robin',
  ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS rules_url text,
  ADD COLUMN IF NOT EXISTS rules_text text,
  ADD COLUMN IF NOT EXISTS prize_image_url text,
  ADD COLUMN IF NOT EXISTS registration_deadline timestamptz,
  ADD COLUMN IF NOT EXISTS theme_color text,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS game text NOT NULL DEFAULT 'efootball',
  ADD COLUMN IF NOT EXISTS game_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS format_config jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.tournaments t
SET organizer_id = o.id
FROM public.organizers o
WHERE t.organizer_id IS NULL AND o.slug = 'efootball-nepal';

CREATE INDEX IF NOT EXISTS tournaments_organizer_idx ON public.tournaments(organizer_id);

-- Form prerequisites used by the public participant-list RPC.
CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  event_name text NOT NULL DEFAULT '',
  cover_image text NOT NULL DEFAULT '',
  payment_qr_url text NOT NULL DEFAULT '',
  registration_fee numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','closed')),
  start_date timestamptz,
  end_date timestamptz,
  max_registrations integer,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  registration_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS event_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cover_image text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS registration_count integer NOT NULL DEFAULT 0;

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

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS submission_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

-- Least-privilege tournament RLS: staff can manage only their organizer's rows.
CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'aashish46ak@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.is_organizer_staff(p_organizer_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND p_organizer_id IS NOT NULL AND (
    public.is_platform_super_admin()
    OR EXISTS (SELECT 1 FROM public.organizers o WHERE o.id = p_organizer_id AND o.owner_user_id = auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.organizer_members m
      WHERE m.organizer_id = p_organizer_id AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin','moderator')
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_organizer_staff(uuid) TO authenticated;
GRANT SELECT ON public.tournaments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.tournaments TO authenticated;
GRANT ALL ON public.tournaments TO service_role;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='tournaments'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.tournaments', r.policyname); END LOOP;
END $$;

CREATE POLICY tournaments_select_public ON public.tournaments
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY tournaments_insert_staff ON public.tournaments
  FOR INSERT TO authenticated WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));
CREATE POLICY tournaments_update_staff ON public.tournaments
  FOR UPDATE TO authenticated
  USING (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));
CREATE POLICY tournaments_delete_admin ON public.tournaments
  FOR DELETE TO authenticated USING (
    organizer_id IS NOT NULL AND (
      public.is_platform_super_admin()
      OR EXISTS (SELECT 1 FROM public.organizers o WHERE o.id=organizer_id AND o.owner_user_id=auth.uid())
      OR EXISTS (SELECT 1 FROM public.organizer_members m WHERE m.organizer_id=organizer_id AND m.user_id=auth.uid() AND m.role IN ('owner','admin'))
    )
  );

-- Public RPC returns only intended public fields; private contact/proof fields are excluded.
CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
  SELECT * INTO form_row FROM public.forms WHERE id=p_form_id AND status IN ('active','closed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Form not found'; END IF;

  FOR rec IN SELECT fs.id, fs.user_id, fs.submission_data, fs.payment_status, fs.submitted_at
    FROM public.form_submissions fs
    WHERE fs.form_id=p_form_id AND coalesce(fs.status,'pending') <> 'rejected'
    ORDER BY fs.submitted_at ASC
  LOOP
    player_name := NULL; in_game := NULL; game_id := NULL; other := '{}'::jsonb;
    avatar := NULL; profile_name := NULL;
    IF rec.user_id IS NOT NULL THEN
      SELECT p.avatar_url, coalesce(nullif(p.full_name,''),nullif(p.username,''))
      INTO avatar, profile_name FROM public.profiles p WHERE p.id=rec.user_id;
    END IF;

    FOR field_elem IN SELECT value FROM jsonb_array_elements(coalesce(form_row.fields,'[]'::jsonb))
    LOOP
      IF NOT coalesce((field_elem->>'visible')::boolean,true) THEN CONTINUE; END IF;
      IF field_elem->>'field_type' IN ('heading','info','file','image','email','phone','url','textarea','date') THEN CONTINUE; END IF;
      label_key := lower(coalesce(field_elem->>'label',''));
      answer_text := rec.submission_data ->> (field_elem->>'id');
      IF answer_text IS NULL OR btrim(answer_text)='' OR answer_text='null' THEN CONTINUE; END IF;
      IF label_key ~ '(full[[:space:]]*name|player[[:space:]]*name|^name$|display[[:space:]]*name)' AND player_name IS NULL THEN
        player_name := left(answer_text,80);
      ELSIF label_key ~ '(in[-[:space:]]?game|ign|game[[:space:]]*name|pes[[:space:]]*name|efootball)' AND in_game IS NULL THEN
        in_game := left(answer_text,80);
      ELSIF label_key ~ '(game[[:space:]]*id|uid|player[[:space:]]*id|konami)' AND game_id IS NULL THEN
        game_id := left(answer_text,80);
      ELSIF char_length(answer_text)<=80 THEN
        other := other || jsonb_build_object(coalesce(field_elem->>'label','Detail'),left(answer_text,80));
      END IF;
    END LOOP;

    pay := CASE WHEN rec.payment_status='paid' THEN 'Paid' ELSE 'Unpaid' END;
    result := result || jsonb_build_array(jsonb_build_object(
      'id',rec.id,'player_name',coalesce(player_name,profile_name,'Player'),
      'in_game_name',coalesce(in_game,'—'),'game_id',coalesce(game_id,'—'),
      'avatar_url',avatar,'other',other,'payment_status',pay,'submitted_at',rec.submitted_at
    ));
  END LOOP;

  RETURN jsonb_build_object('form',jsonb_build_object(
    'id',form_row.id,'title',form_row.title,'event_name',form_row.event_name,
    'description',form_row.description,'cover_image',form_row.cover_image,
    'registration_fee',coalesce(form_row.registration_fee,0),
    'registration_count',form_row.registration_count,'organizer_id',form_row.organizer_id
  ),'participants',result);
END;
$$;

REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS form_submissions_form_idx ON public.form_submissions(form_id,submitted_at DESC);
NOTIFY pgrst, 'reload schema';
COMMIT;
