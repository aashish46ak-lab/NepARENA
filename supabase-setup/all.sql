-- ============================================================
-- NepARENA consolidated, idempotent database bootstrap
-- Run this one file once in the Supabase SQL Editor.
-- It repairs missing core tables, functions, grants, RLS, and
-- public form participants while preserving existing rows.
-- ============================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('owner','admin','moderator','member');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.tournament_status AS ENUM (
    'draft','upcoming','registration_open','registration_closed','check_in','live','ongoing','completed','archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.participant_status AS ENUM ('pending','approved','rejected');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Core account/profile tables
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE,
  full_name text,
  avatar_url text,
  favourite_club text,
  bio text,
  country text,
  social_links jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_suspended boolean NOT NULL DEFAULT false,
  has_password boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS country text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_password boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.profiles TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

DROP POLICY IF EXISTS "profiles read" ON public.profiles;
CREATE POLICY "profiles read" ON public.profiles FOR SELECT USING (true);
DROP POLICY IF EXISTS "profiles insert self" ON public.profiles;
CREATE POLICY "profiles insert self" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles update self" ON public.profiles;
CREATE POLICY "profiles update self" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "roles read" ON public.user_roles;
CREATE POLICY "roles read" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE VIEW public.public_members AS
SELECT id, username, full_name, avatar_url, is_verified, is_suspended, created_at
FROM public.profiles;
GRANT SELECT ON public.public_members TO anon, authenticated;

-- Organizers and memberships
CREATE TABLE IF NOT EXISTS public.organizers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT UNIQUE,
  name text NOT NULL,
  tagline text,
  description text,
  logo_url text,
  banner_url text,
  contact_email text,
  website_url text,
  primary_color text,
  secondary_color text,
  primary_game text,
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','suspended','rejected','deleted')),
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS website_url text;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS primary_color text;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS secondary_color text;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS primary_game text;
ALTER TABLE public.organizers ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.organizer_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'moderator' CHECK (role IN ('owner','admin','moderator')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organizer_id, user_id)
);

ALTER TABLE public.organizers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_members ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.organizers TO anon, authenticated;
GRANT ALL ON public.organizers TO service_role;
GRANT SELECT ON public.organizer_members TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.organizer_members TO authenticated;
GRANT ALL ON public.organizer_members TO service_role;

INSERT INTO public.organizers (slug, name, tagline, description, status, is_verified)
VALUES ('efootball-nepal','eFootball Nepal','Competitive eFootball in Nepal','Tournaments and community for Nepal.','active',true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.organizer_members (organizer_id, user_id, role)
SELECT o.id, u.id, 'owner'
FROM public.organizers o
JOIN auth.users u ON lower(coalesce(u.email,'')) = 'aashish46ak@gmail.com'
WHERE o.slug = 'efootball-nepal'
ON CONFLICT (organizer_id, user_id) DO UPDATE SET role = 'owner';

DROP POLICY IF EXISTS organizers_public_read ON public.organizers;
CREATE POLICY organizers_public_read ON public.organizers
  FOR SELECT TO anon, authenticated USING (status = 'active');

DROP POLICY IF EXISTS organizer_members_self_read ON public.organizer_members;
CREATE POLICY organizer_members_self_read ON public.organizer_members
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Authorization helpers
CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email','')) IN ('aashish46ak@gmail.com','baralk851@gmail.com');
$$;

CREATE OR REPLACE FUNCTION public.is_admin(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_platform_super_admin() OR EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.user_id = p_user_id AND r.role IN ('owner','admin','moderator')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user_id AND r.role = p_role);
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
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_organizer_staff(uuid) TO authenticated;

-- Tournaments and tournament engine
CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  description text,
  banner_url text,
  status text NOT NULL DEFAULT 'upcoming',
  registration_open boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  logo_url text,
  rules_url text,
  rules_text text,
  prize_image_url text,
  bracket_type text NOT NULL DEFAULT 'round_robin',
  format_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  prize_pool text,
  registration_fee numeric(10,2) NOT NULL DEFAULT 0,
  participants_count integer NOT NULL DEFAULT 0,
  max_players integer,
  registration_deadline timestamptz,
  theme_color text,
  image_url text,
  starts_at timestamptz,
  ends_at timestamptz,
  organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL,
  game text NOT NULL DEFAULT 'efootball',
  game_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS format_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game text NOT NULL DEFAULT 'efootball';
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS max_players integer;

UPDATE public.tournaments t SET organizer_id=o.id
FROM public.organizers o WHERE t.organizer_id IS NULL AND o.slug='efootball-nepal';

CREATE INDEX IF NOT EXISTS tournaments_organizer_idx ON public.tournaments(organizer_id);
CREATE INDEX IF NOT EXISTS tournaments_status_idx ON public.tournaments(status);

ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tournaments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.tournaments TO authenticated;
GRANT ALL ON public.tournaments TO service_role;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='tournaments'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.tournaments', r.policyname); END LOOP;
END $$;

CREATE POLICY tournaments_select_public ON public.tournaments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY tournaments_insert_staff ON public.tournaments FOR INSERT TO authenticated
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));
CREATE POLICY tournaments_update_staff ON public.tournaments FOR UPDATE TO authenticated
  USING (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id))
  WITH CHECK (organizer_id IS NOT NULL AND public.is_organizer_staff(organizer_id));
CREATE POLICY tournaments_delete_admin ON public.tournaments FOR DELETE TO authenticated
  USING (organizer_id IS NOT NULL AND (
    public.is_platform_super_admin()
    OR EXISTS (SELECT 1 FROM public.organizers o WHERE o.id=organizer_id AND o.owner_user_id=auth.uid())
    OR EXISTS (SELECT 1 FROM public.organizer_members m WHERE m.organizer_id=organizer_id AND m.user_id=auth.uid() AND m.role IN ('owner','admin'))
  ));

CREATE TABLE IF NOT EXISTS public.tournament_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  player_name text NOT NULL,
  club text,
  status public.participant_status NOT NULL DEFAULT 'pending',
  seed integer,
  photo_url text,
  club_logo_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  matchday_id uuid,
  round integer NOT NULL DEFAULT 1,
  position integer NOT NULL DEFAULT 1,
  home_id uuid REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  away_id uuid REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  home_score integer,
  away_score integer,
  played boolean NOT NULL DEFAULT false,
  scheduled_at timestamptz,
  notes text,
  status text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tournament_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tournament_participants TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.tournament_participants TO authenticated;
GRANT ALL ON public.tournament_participants TO service_role;
GRANT SELECT ON public.matches TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.matches TO authenticated;
GRANT ALL ON public.matches TO service_role;

-- Forms and submissions
CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 150),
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

ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.form_fields (
  id uuid PRIMARY KEY,
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  field_type text NOT NULL,
  label text NOT NULL,
  placeholder text,
  description text,
  required boolean NOT NULL DEFAULT false,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text NOT NULL DEFAULT '',
  submission_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  payment_status text NOT NULL DEFAULT 'unpaid',
  payment_mode text NOT NULL DEFAULT 'pay_later',
  is_manual boolean NOT NULL DEFAULT false,
  manual_avatar_url text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);

ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'pay_later';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS is_manual boolean NOT NULL DEFAULT false;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS manual_avatar_url text;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS updated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_user_uidx
  ON public.form_submissions(form_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS form_submissions_form_idx
  ON public.form_submissions(form_id, submitted_at DESC);

ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.forms TO anon, authenticated;
GRANT ALL ON public.forms TO service_role;
GRANT SELECT ON public.form_fields TO anon, authenticated;
GRANT ALL ON public.form_fields TO service_role;
GRANT SELECT, DELETE ON public.form_submissions TO authenticated;
GRANT UPDATE (status, payment_status) ON public.form_submissions TO authenticated;
GRANT ALL ON public.form_submissions TO service_role;

-- Stable form management helper. Drop it before recreating to remove legacy
-- parameter-name conflicts. Dependent policies are recreated below.
DROP FUNCTION IF EXISTS public.can_manage_form(uuid) CASCADE;

CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.organizers WHERE id=p_org AND owner_user_id=auth.uid())
    OR EXISTS (SELECT 1 FROM public.organizer_members WHERE organizer_id=p_org AND user_id=auth.uid() AND role IN ('owner','admin','moderator'))
  );
$$;

CREATE FUNCTION public.can_manage_form(p_form_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id=p_form_id
      AND public.can_manage_registration_forms(f.organizer_id)
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms FOR SELECT TO anon, authenticated USING(status IN ('active','closed'));
DROP POLICY IF EXISTS forms_own_drafts ON public.forms;
CREATE POLICY forms_own_drafts ON public.forms FOR SELECT TO authenticated
  USING(status='draft' AND public.can_manage_registration_forms(organizer_id));
DROP POLICY IF EXISTS forms_manage ON public.forms;
CREATE POLICY forms_manage ON public.forms FOR ALL TO authenticated
  USING(public.can_manage_registration_forms(organizer_id))
  WITH CHECK(public.can_manage_registration_forms(organizer_id));
DROP POLICY IF EXISTS forms_delete ON public.forms;
CREATE POLICY forms_delete ON public.forms FOR DELETE TO authenticated
  USING(public.can_manage_registration_forms(organizer_id));

DROP POLICY IF EXISTS fields_read ON public.form_fields;
CREATE POLICY fields_read ON public.form_fields FOR SELECT TO anon, authenticated
  USING(EXISTS (SELECT 1 FROM public.forms f WHERE f.id=form_id AND f.status IN ('active','closed')));

DROP POLICY IF EXISTS submissions_read ON public.form_submissions;
CREATE POLICY submissions_read ON public.form_submissions FOR SELECT TO authenticated
  USING(user_id=auth.uid() OR public.can_manage_form(form_id));
DROP POLICY IF EXISTS submissions_update ON public.form_submissions;
CREATE POLICY submissions_update ON public.form_submissions FOR UPDATE TO authenticated
  USING(public.can_manage_form(form_id)) WITH CHECK(public.can_manage_form(form_id));
DROP POLICY IF EXISTS submissions_delete ON public.form_submissions;
CREATE POLICY submissions_delete ON public.form_submissions FOR DELETE TO authenticated
  USING(public.can_manage_form(form_id));

-- Public participant list RPC. It deliberately returns an empty array for
-- a public form that has no submissions instead of exposing database errors.
CREATE OR REPLACE FUNCTION public.list_public_form_participants(p_form_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
  frm public.forms%ROWTYPE;
  rec record;
  field_elem jsonb;
  label_key text;
  answer_text text;
  avatar text;
  profile_name text;
  player_name text;
  in_game text;
  game_id text;
  details jsonb;
  pay text;
  result jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO frm FROM public.forms WHERE id=p_form_id AND status IN ('active','closed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Form not found or not public'; END IF;

  FOR rec IN
    SELECT s.id,s.user_id,s.submission_data,s.payment_status,s.submitted_at
    FROM public.form_submissions s
    WHERE s.form_id=p_form_id AND coalesce(s.status,'pending') <> 'rejected'
    ORDER BY s.submitted_at ASC,s.id ASC
  LOOP
    avatar:=NULL; profile_name:=NULL; player_name:=NULL; in_game:=NULL; game_id:=NULL; details:='{}'::jsonb;

    IF rec.user_id IS NOT NULL THEN
      SELECT p.avatar_url,coalesce(nullif(p.full_name,''),nullif(p.username,''))
      INTO avatar,profile_name FROM public.profiles p WHERE p.id=rec.user_id;
    END IF;

    FOR field_elem IN SELECT value FROM jsonb_array_elements(coalesce(frm.fields,'[]'::jsonb))
    LOOP
      IF NOT coalesce((field_elem->>'visible')::boolean,true) THEN CONTINUE; END IF;
      IF field_elem->>'field_type' IN ('heading','info','file','image','email','phone','url','textarea','date') THEN CONTINUE; END IF;
      label_key:=lower(coalesce(field_elem->>'label',''));
      answer_text:=rec.submission_data ->> (field_elem->>'id');
      IF answer_text IS NULL OR btrim(answer_text)='' OR answer_text='null' THEN CONTINUE; END IF;

      IF label_key ~ '(full[[:space:]]*name|player[[:space:]]*name|^name$|display[[:space:]]*name)' AND player_name IS NULL THEN
        player_name:=left(answer_text,80);
      ELSIF label_key ~ '(in[-[:space:]]?game|ign|game[[:space:]]*name|pes[[:space:]]*name|efootball)' AND in_game IS NULL THEN
        in_game:=left(answer_text,80);
      ELSIF label_key ~ '(game[[:space:]]*id|uid|player[[:space:]]*id|konami)' AND game_id IS NULL THEN
        game_id:=left(answer_text,80);
      ELSIF char_length(answer_text)<=80 THEN
        details:=details || jsonb_build_object(coalesce(field_elem->>'label','Detail'),left(answer_text,80));
      END IF;
    END LOOP;

    pay:=CASE WHEN rec.payment_status='paid' THEN 'Paid' ELSE 'Unpaid' END;
    result:=result || jsonb_build_array(jsonb_build_object(
      'id',rec.id,
      'player_name',coalesce(player_name,profile_name,'Player'),
      'in_game_name',coalesce(in_game,'—'),
      'game_id',coalesce(game_id,'—'),
      'avatar_url',avatar,
      'other',details,
      'payment_status',pay,
      'submitted_at',rec.submitted_at
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'form',jsonb_build_object(
      'id',frm.id,'title',frm.title,'event_name',frm.event_name,
      'description',frm.description,'cover_image',frm.cover_image,
      'registration_fee',coalesce(frm.registration_fee,0),
      'registration_count',frm.registration_count,'organizer_id',frm.organizer_id
    ),
    'participants',result
  );
END;
$$;
REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon,authenticated,service_role;

-- Small, commonly-used admin/content tables
CREATE TABLE IF NOT EXISTS public.site_settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_name text,tagline text,logo_url text,hero_title text,hero_subtitle text,hero_image_url text,about_short text,footer_text text,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.announcements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text NOT NULL,body text NOT NULL,image_url text,is_pinned boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.hall_of_fame (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),player_name text NOT NULL,achievement text NOT NULL,tournament text,photo_url text,year integer,sort_order integer NOT NULL DEFAULT 0,source_tournament_id uuid);
CREATE TABLE IF NOT EXISTS public.tournament_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tournament_name text NOT NULL,winner text NOT NULL,runner_up text,third_place text,year integer NOT NULL,banner_url text,prize_pool text,sort_order integer NOT NULL DEFAULT 0,source_tournament_id uuid,organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS public.gallery (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),image_url text NOT NULL,caption text,sort_order integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.sponsors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,logo_url text,website_url text,tier text NOT NULL DEFAULT 'partner',sort_order integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS public.community_links (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),platform text NOT NULL,label text NOT NULL,url text NOT NULL,icon text,sort_order integer NOT NULL DEFAULT 0,organizer_id uuid REFERENCES public.organizers(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS public.owner_info (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,title text NOT NULL,bio text NOT NULL DEFAULT '',photo_url text,email text,contact text);
CREATE TABLE IF NOT EXISTS public.moderators (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,role_title text NOT NULL DEFAULT 'Moderator',bio text,photo_url text,sort_order integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tournament_id uuid REFERENCES public.tournaments(id) ON DELETE SET NULL,reporter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,player_name text,type text,reason text,screenshot_url text,description text,status text NOT NULL DEFAULT 'pending',created_at timestamptz NOT NULL DEFAULT now());

-- Storage buckets used by NepARENA uploads
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES
 ('efn-public','efn-public',true,5242880,ARRAY['image/png','image/jpeg','image/webp','image/gif','application/pdf']),
 ('uploads','uploads',true,5242880,ARRAY['image/png','image/jpeg','image/webp','image/gif','application/pdf']),
 ('form-uploads','form-uploads',false,5242880,ARRAY['image/png','image/jpeg','application/pdf','image/webp'])
ON CONFLICT (id) DO UPDATE SET public=EXCLUDED.public,file_size_limit=EXCLUDED.file_size_limit;

NOTIFY pgrst, 'reload schema';
COMMIT;
