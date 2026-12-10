-- ============================================================================
-- NepARENA MASTER SQL — Final Pre-Launch Production Audit
-- Run ONCE in Supabase SQL Editor. Idempotent (safe to re-run).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 0. EXTENSIONS & BASE TYPES
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('owner','admin','moderator','member');
EXCEPTION WHEN DUPLICATE_OBJECT THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.tournament_status AS ENUM ('draft','upcoming','registration_open','registration_closed','check_in','live','ongoing','completed','archived');
EXCEPTION WHEN DUPLICATE_OBJECT THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.participant_status AS ENUM ('pending','approved','rejected');
EXCEPTION WHEN DUPLICATE_OBJECT THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.sponsor_tier AS ENUM ('platinum','gold','silver','partner');
EXCEPTION WHEN DUPLICATE_OBJECT THEN NULL; END $$;

-- ============================================================================
-- 1. CORE TABLES (profiles, organizers, organizer_members, tournaments)
-- ============================================================================

-- Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE,
  full_name text,
  avatar_url text,
  favourite_club text,
  bio text,
  country text,
  social_links jsonb DEFAULT '{}',
  is_suspended boolean NOT NULL DEFAULT false,
  has_password boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Organizers
CREATE TABLE IF NOT EXISTS public.organizers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  tagline text,
  description text,
  logo_url text,
  banner_url text,
  primary_color text DEFAULT '#2563eb',
  secondary_color text DEFAULT '#dc2626',
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','suspended','rejected')),
  is_verified boolean NOT NULL DEFAULT false,
  website_url text,
  contact_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS organizers_slug_idx ON public.organizers (slug);
CREATE INDEX IF NOT EXISTS organizers_owner_idx ON public.organizers (owner_user_id);
CREATE INDEX IF NOT EXISTS organizers_status_idx ON public.organizers (status);

-- Organizer Members
CREATE TABLE IF NOT EXISTS public.organizer_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'moderator' CHECK (role IN ('owner','admin','moderator')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organizer_id, user_id)
);
CREATE INDEX IF NOT EXISTS organizer_members_user_idx ON public.organizer_members (user_id);

-- Organizer Followers
CREATE TABLE IF NOT EXISTS public.organizer_followers (
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organizer_id, user_id)
);
CREATE INDEX IF NOT EXISTS organizer_followers_user_idx ON public.organizer_followers (user_id);

-- Organizer Invitations
CREATE TABLE IF NOT EXISTS public.organizer_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  token text NOT NULL UNIQUE,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  organizer_id uuid REFERENCES public.organizers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Tournaments (ensure all columns exist)
CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  description text,
  banner_url text,
  status public.tournament_status NOT NULL DEFAULT 'upcoming',
  registration_open boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  is_featured boolean NOT NULL DEFAULT false,
  logo_url text,
  rules_url text,
  rules_text text,
  prize_image_url text,
  bracket_type text NOT NULL DEFAULT 'single_elim',
  format_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  prize_pool text,
  registration_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (registration_fee >= 0),
  participants_count integer NOT NULL DEFAULT 0,
  max_players integer,
  registration_deadline timestamptz,
  theme_color text,
  image_url text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  game text NOT NULL DEFAULT 'efootball',
  game_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL
);

-- Add missing columns if table existed before
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS slug text UNIQUE;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS rules_url text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS rules_text text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS prize_image_url text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS format_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS prize_pool text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS participants_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS max_players integer;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS registration_deadline timestamptz;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS theme_color text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game text NOT NULL DEFAULT 'efootball';
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS organizer_id uuid REFERENCES public.organizers(id) ON DELETE SET NULL;

-- Ensure registration_fee constraint
DO $$ BEGIN
  ALTER TABLE public.tournaments ADD CONSTRAINT tournaments_registration_fee_check CHECK (registration_fee >= 0);
EXCEPTION WHEN DUPLICATE_OBJECT THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS tournaments_organizer_idx ON public.tournaments (organizer_id);
CREATE INDEX IF NOT EXISTS tournaments_game_idx ON public.tournaments (game);
CREATE INDEX IF NOT EXISTS tournaments_status_idx ON public.tournaments (status);

-- ============================================================================
-- 2. TOURNAMENT ENGINE (participants, matches, matchdays, standings, history)
-- ============================================================================

-- Tournament Participants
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
CREATE INDEX IF NOT EXISTS participants_tournament_idx ON public.tournament_participants (tournament_id);
CREATE INDEX IF NOT EXISTS participants_user_idx ON public.tournament_participants (user_id);

-- Matches
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  matchday_id uuid REFERENCES public.matchdays(id) ON DELETE SET NULL,
  home_id uuid REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  away_id uuid REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  home_score integer,
  away_score integer,
  played boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled',
  round integer NOT NULL DEFAULT 1,
  position integer NOT NULL DEFAULT 1,
  scheduled_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  stage_id text,
  stage_type text,
  group_key text,
  leg integer NOT NULL DEFAULT 1,
  series_key text,
  aggregate_home integer,
  aggregate_away integer,
  is_aggregate_decider boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS matches_tournament_idx ON public.matches (tournament_id, round, position);
CREATE INDEX IF NOT EXISTS matches_stage_idx ON public.matches (tournament_id, stage_id, round, leg, position);
CREATE INDEX IF NOT EXISTS matches_series_idx ON public.matches (tournament_id, series_key) WHERE series_key IS NOT NULL;

-- Matchdays
CREATE TABLE IF NOT EXISTS public.matchdays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  notify_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS matchdays_tournament_idx ON public.matchdays (tournament_id, sort_order);

-- Tournament Standings (VIEW - do not alter as table)
DROP VIEW IF EXISTS public.tournament_standings;
CREATE VIEW public.tournament_standings AS
WITH played AS (
  SELECT tournament_id, home_id AS pid, home_score AS gf, away_score AS ga FROM public.matches WHERE played
  UNION ALL
  SELECT tournament_id, away_id AS pid, away_score AS gf, home_score AS ga FROM public.matches WHERE played
)
SELECT
  p.id AS participant_id,
  p.tournament_id,
  p.player_name,
  p.club,
  COUNT(pl.pid) AS played,
  COUNT(*) FILTER (WHERE pl.gf > pl.ga) AS won,
  COUNT(*) FILTER (WHERE pl.gf = pl.ga) AS drawn,
  COUNT(*) FILTER (WHERE pl.gf < pl.ga) AS lost,
  COALESCE(SUM(pl.gf), 0) AS goals_for,
  COALESCE(SUM(pl.ga), 0) AS goals_against,
  COALESCE(SUM(pl.gf), 0) - COALESCE(SUM(pl.ga), 0) AS goal_diff,
  (COUNT(*) FILTER (WHERE pl.gf > pl.ga)) * 3 + (COUNT(*) FILTER (WHERE pl.gf = pl.ga)) AS points
FROM public.tournament_participants p
LEFT JOIN played pl ON pl.pid = p.id
WHERE p.status = 'approved'
GROUP BY p.id, p.tournament_id, p.player_name, p.club;

-- Tournament History
CREATE TABLE IF NOT EXISTS public.tournament_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_name text NOT NULL,
  winner text NOT NULL,
  runner_up text,
  third_place text,
  year integer NOT NULL,
  banner_url text,
  prize_pool text,
  sort_order integer NOT NULL DEFAULT 0,
  source_tournament_id uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS tournament_history_source_uniq ON public.tournament_history (source_tournament_id) WHERE source_tournament_id IS NOT NULL;

-- Hall of Fame
CREATE TABLE IF NOT EXISTS public.hall_of_fame (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_name text NOT NULL,
  achievement text NOT NULL,
  tournament text,
  photo_url text,
  year integer,
  sort_order integer NOT NULL DEFAULT 0,
  source_tournament_id uuid
);

-- ============================================================================
-- 3. FORMS SYSTEM (forms, form_submissions, form_fields)
-- ============================================================================

-- Forms
CREATE TABLE IF NOT EXISTS public.forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES public.organizers(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  event_name text NOT NULL DEFAULT '' CHECK (char_length(event_name) <= 150),
  cover_image text NOT NULL DEFAULT '',
  payment_qr_url text NOT NULL DEFAULT '',
  registration_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (registration_fee >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','closed')),
  start_date timestamptz,
  end_date timestamptz,
  max_registrations integer CHECK (max_registrations IS NULL OR max_registrations BETWEEN 1 AND 100000),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'),
  registration_count integer NOT NULL DEFAULT 0 CHECK (registration_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date > start_date)
);

ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS cover_image text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS payment_qr_url text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS event_name text NOT NULL DEFAULT '';
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS registration_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS forms_organizer_idx ON public.forms (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS forms_active_idx ON public.forms (status, end_date);

-- Form Submissions (with all required columns)
CREATE TABLE IF NOT EXISTS public.form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text NOT NULL DEFAULT '' CHECK (char_length(user_email) <= 255),
  submission_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(submission_data) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','pending')),
  payment_method text,
  payment_screenshot_url text,
  submitted_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure all columns exist with correct types
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS payment_screenshot_url text;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS user_email text NOT NULL DEFAULT '';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS submission_data jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.form_submissions ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

-- Fix payment_status constraint
DO $$ BEGIN
  ALTER TABLE public.form_submissions DROP CONSTRAINT IF EXISTS form_submissions_payment_status_check;
  ALTER TABLE public.form_submissions ADD CONSTRAINT form_submissions_payment_status_check CHECK (payment_status IN ('unpaid','paid','pending'));
EXCEPTION WHEN OTHERS THEN NULL; END $$;

UPDATE public.form_submissions SET payment_status = 'unpaid' WHERE payment_status IS NULL OR payment_status NOT IN ('unpaid','paid','pending');

CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_user_uidx ON public.form_submissions (form_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS form_submissions_form_idx ON public.form_submissions (form_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS form_submissions_email_idx ON public.form_submissions (form_id, lower(user_email));

-- Form Fields (legacy - kept for compatibility)
CREATE TABLE IF NOT EXISTS public.form_fields (
  id uuid PRIMARY KEY,
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  field_type text NOT NULL,
  label text NOT NULL,
  placeholder text,
  description text,
  required boolean NOT NULL DEFAULT false,
  options jsonb NOT NULL DEFAULT '[]',
  validation_rules jsonb NOT NULL DEFAULT '{}',
  display_order integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_fields_form_idx ON public.form_fields (form_id, display_order);

-- ============================================================================
-- 4. MATCH SUBMISSIONS & NOTIFICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.match_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE,
  participant_id uuid REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  home_score integer,
  away_score integer,
  note text,
  screenshot_url text,
  proof_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS match_submissions_match_idx ON public.match_submissions (match_id);
CREATE INDEX IF NOT EXISTS match_submissions_user_idx ON public.match_submissions (user_id);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  type text,
  link text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id, read_at);

-- ============================================================================
-- 5. COMMUNITY / CONTENT TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  image_url text,
  is_pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.gallery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  image_url text NOT NULL,
  caption text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  logo_url text,
  website_url text,
  tier public.sponsor_tier NOT NULL DEFAULT 'partner',
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.community_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL,
  label text NOT NULL,
  url text NOT NULL,
  icon text,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.site_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_name text NOT NULL DEFAULT 'eFootball Nepal',
  tagline text NOT NULL DEFAULT 'The official home of competitive eFootball in Nepal.',
  logo_url text,
  hero_title text NOT NULL DEFAULT 'Nepal''s home for competitive eFootball',
  hero_subtitle text NOT NULL DEFAULT 'Tournaments, rankings, and a growing community of Nepali eFootball players.',
  hero_image_url text,
  about_short text NOT NULL DEFAULT 'eFootball Nepal is the official platform organizing competitive eFootball tournaments and community events across Nepal.',
  footer_text text NOT NULL DEFAULT '© eFootball Nepal',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.owner_info (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  title text NOT NULL,
  bio text NOT NULL DEFAULT '',
  photo_url text,
  email text,
  contact text
);

CREATE TABLE IF NOT EXISTS public.moderators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  role_title text NOT NULL DEFAULT 'Moderator',
  bio text,
  photo_url text,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);

-- ============================================================================
-- 6. HELPER FUNCTIONS (can_manage_registration_forms, can_manage_form, etc.)
-- ============================================================================

DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

DROP FUNCTION IF EXISTS public.is_admin(uuid);
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('owner','admin','moderator'))
$$;

DROP FUNCTION IF EXISTS public.is_platform_super_admin(uuid);
CREATE OR REPLACE FUNCTION public.is_platform_super_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'owner')
$$;

DROP FUNCTION IF EXISTS public.can_manage_registration_forms(uuid);
CREATE OR REPLACE FUNCTION public.can_manage_registration_forms(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.organizers WHERE id = p_org AND owner_user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.organizer_members WHERE organizer_id = p_org AND user_id = auth.uid() AND role IN ('owner','admin','moderator'))
  )
$$;

-- Drop first to allow parameter name changes
DROP FUNCTION IF EXISTS public.can_manage_form(uuid);
CREATE OR REPLACE FUNCTION public.can_manage_form(p_form_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.forms f
    WHERE f.id = p_form_id
      AND public.can_manage_registration_forms(f.organizer_id)
  )
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_platform_super_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_registration_forms(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_form(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_registration_forms(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_form(uuid) TO authenticated, service_role;

-- ============================================================================
-- 7. FORM VALIDATION & RPC FUNCTIONS
-- ============================================================================

-- validate_registration_fields
DROP FUNCTION IF EXISTS public.validate_registration_fields(jsonb);
CREATE OR REPLACE FUNCTION public.validate_registration_fields(p_fields jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE f jsonb; ids text[] := '{}'; t text;
  min_len integer; max_len integer; min_num numeric; max_num numeric;
BEGIN
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'array' OR jsonb_array_length(p_fields) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Add between 1 and 50 fields';
  END IF;
  FOR f IN SELECT value FROM jsonb_array_elements(p_fields) LOOP
    PERFORM (f->>'id')::uuid;
    IF f->>'id' = ANY (ids) THEN RAISE EXCEPTION 'Duplicate field'; END IF;
    ids := array_append(ids, f->>'id');
    t := f->>'field_type';
    IF t IS NULL OR t NOT IN ('short_text','long_text','number','email','phone','select','radio','checkboxes','date','file','image','url','yes_no','heading','info') THEN
      RAISE EXCEPTION 'Invalid field type';
    END IF;
    IF char_length(trim(coalesce(f->>'label',''))) NOT BETWEEN 1 AND 150
       OR char_length(coalesce(f->>'description','')) > 1000
       OR char_length(coalesce(f->>'placeholder','')) > 200
       OR char_length(coalesce(f->>'default_value','')) > 10000 THEN
      RAISE EXCEPTION 'Invalid field text';
    END IF;
    IF jsonb_typeof(f->'required') IS DISTINCT FROM 'boolean' OR jsonb_typeof(f->'visible') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid field flags';
    END IF;
    IF jsonb_typeof(f->'options') IS DISTINCT FROM 'array' OR jsonb_array_length(f->'options') > 100 THEN
      RAISE EXCEPTION 'Invalid options';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(f->'options') o WHERE jsonb_typeof(o) <> 'string' OR char_length(o#>>'{}') NOT BETWEEN 1 AND 150) THEN
      RAISE EXCEPTION 'Invalid option';
    END IF;
    IF t IN ('select','radio','checkboxes') AND jsonb_array_length(f->'options') = 0 THEN
      RAISE EXCEPTION 'Add options';
    END IF;
    min_len := nullif(trim(coalesce(f->>'min_length','')),'')::integer;
    max_len := nullif(trim(coalesce(f->>'max_length','')),'')::integer;
    min_num := nullif(trim(coalesce(f->>'min_number','')),'')::numeric;
    max_num := nullif(trim(coalesce(f->>'max_number','')),'')::numeric;
    IF min_len IS NOT NULL AND (min_len < 0 OR min_len > 10000) THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF max_len IS NOT NULL AND max_len NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF min_len IS NOT NULL AND max_len IS NOT NULL AND min_len > max_len THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
    IF min_num IS NOT NULL AND max_num IS NOT NULL AND min_num > max_num THEN RAISE EXCEPTION 'Invalid validation limits'; END IF;
  END LOOP;
END; $$;

REVOKE ALL ON FUNCTION public.validate_registration_fields(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_registration_fields(jsonb) TO authenticated, service_role;

-- save_registration_form
DROP FUNCTION IF EXISTS public.save_registration_form(jsonb);
CREATE OR REPLACE FUNCTION public.save_registration_form(p_form jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fid uuid := (p_form->>'id')::uuid;
  oid uuid := (p_form->>'organizer_id')::uuid;
  old_oid uuid;
  f jsonb;
  n integer := 0;
  v_start timestamptz;
  v_end timestamptz;
  v_max integer;
  v_fee numeric(10,2);
  v_qr text;
  v_cover text;
BEGIN
  IF NOT public.can_manage_registration_forms(oid) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT organizer_id INTO old_oid FROM public.forms WHERE id = fid FOR UPDATE;
  IF old_oid IS NOT NULL AND old_oid <> oid THEN RAISE EXCEPTION 'Cannot move a form to another organizer'; END IF;
  PERFORM public.validate_registration_fields(p_form->'fields');
  v_cover := coalesce(p_form->>'cover_image','');
  IF char_length(v_cover) > 2000 OR (v_cover <> '' AND v_cover !~ '^https://') THEN RAISE EXCEPTION 'Invalid cover image'; END IF;
  v_qr := coalesce(p_form->>'payment_qr_url','');
  IF char_length(v_qr) > 2000 OR (v_qr <> '' AND v_qr !~ '^https://') THEN RAISE EXCEPTION 'Invalid payment QR URL'; END IF;
  IF jsonb_typeof(p_form->'settings'->'login_required') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_form->'settings'->'multiple_submissions') IS DISTINCT FROM 'boolean'
     OR char_length(trim(coalesce(p_form->'settings'->>'success_message',''))) NOT BETWEEN 1 AND 1000
     OR char_length(trim(coalesce(p_form->'settings'->>'submit_text',''))) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Invalid form settings';
  END IF;
  v_start := nullif(trim(coalesce(p_form->>'start_date','')),'')::timestamptz;
  v_end := nullif(trim(coalesce(p_form->>'end_date','')),'')::timestamptz;
  v_max := nullif(trim(coalesce(p_form->>'max_registrations','')),'')::integer;
  v_fee := coalesce(nullif(trim(coalesce(p_form->>'registration_fee','')),'')::numeric, 0);
  IF v_fee < 0 THEN RAISE EXCEPTION 'Registration fee must be >= 0'; END IF;
  INSERT INTO public.forms (id, organizer_id, title, description, event_name, cover_image, payment_qr_url, registration_fee, status, start_date, end_date, max_registrations, settings, fields)
  VALUES (fid, oid, trim(p_form->>'title'), coalesce(p_form->>'description',''), coalesce(p_form->>'event_name',''), v_cover, v_qr, v_fee, p_form->>'status', v_start, v_end, v_max, p_form->'settings', p_form->'fields')
  ON CONFLICT (id) DO UPDATE SET
    title=excluded.title, description=excluded.description, event_name=excluded.event_name,
    cover_image=excluded.cover_image, payment_qr_url=excluded.payment_qr_url, registration_fee=excluded.registration_fee,
    status=excluded.status, start_date=excluded.start_date, end_date=excluded.end_date,
    max_registrations=excluded.max_registrations, settings=excluded.settings, fields=excluded.fields, updated_at=now();
  DELETE FROM public.form_fields WHERE form_id = fid;
  FOR f IN SELECT value FROM jsonb_array_elements(p_form->'fields') LOOP
    INSERT INTO public.form_fields (id, form_id, field_type, label, placeholder, description, required, options, validation_rules, display_order)
    VALUES ((f->>'id')::uuid, fid, f->>'field_type', f->>'label', f->>'placeholder', f->>'description', (f->>'required')::boolean, f->'options', f-'id'-'label'-'field_type'-'placeholder'-'description'-'required'-'options', n);
    n := n + 1;
  END LOOP;
  RETURN fid;
END; $$;

REVOKE ALL ON FUNCTION public.save_registration_form(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_registration_form(jsonb) TO authenticated;

-- submit_registration_form (handles Pay Now / Pay Later logic)
DROP FUNCTION IF EXISTS public.submit_registration_form(uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.submit_registration_form(p_form_id uuid, p_answers jsonb, p_email text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  frm public.forms%ROWTYPE;
  f jsonb;
  v jsonb;
  s text;
  email text;
  sid uuid;
  num numeric;
  choice jsonb;
  payment_mode text;
  payment_ss_field_id text;
BEGIN
  SELECT * INTO frm FROM public.forms WHERE id = p_form_id FOR UPDATE;
  IF NOT FOUND OR frm.status <> 'active' OR (frm.start_date IS NOT NULL AND now() < frm.start_date)
     OR (frm.end_date IS NOT NULL AND now() >= frm.end_date)
     OR (frm.max_registrations IS NOT NULL AND frm.registration_count >= frm.max_registrations) THEN
    RAISE EXCEPTION 'Registration is closed';
  END IF;
  IF (frm.settings->>'login_required')::boolean AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please sign in to register';
  END IF;
  email := lower(trim(CASE WHEN auth.uid() IS NOT NULL THEN auth.jwt()->>'email' ELSE p_email END));
  IF email IS NULL OR char_length(email) > 255 OR email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;
  IF NOT (frm.settings->>'multiple_submissions')::boolean AND EXISTS(
    SELECT 1 FROM public.form_submissions
    WHERE form_id = p_form_id AND (lower(user_email) = email OR (auth.uid() IS NOT NULL AND user_id = auth.uid()))
  ) THEN
    RAISE EXCEPTION 'You have already registered';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text) > 600000 THEN
    RAISE EXCEPTION 'Invalid answers';
  END IF;

  -- Determine payment mode from answers (Pay Now vs Pay Later)
  payment_mode := COALESCE(p_answers->>'payment_mode', 'pay_later');
  -- Find payment screenshot field ID
  FOR f IN SELECT value FROM jsonb_array_elements(frm.fields) LOOP
    IF (f->>'field_type') IN ('image','file') AND (f->>'label' ILIKE '%payment%' OR f->>'label' ILIKE '%screenshot%' OR f->>'label' ILIKE '%ss%' OR f->>'label' ILIKE '%slip%' OR f->>'label' ILIKE '%esewa%' OR f->>'label' ILIKE '%khalti%' OR f->>'label' ILIKE '%receipt%' OR f->>'label' ILIKE '%qr%') THEN
      payment_ss_field_id := f->>'id';
    END IF;
  END LOOP;

  FOR f IN SELECT value FROM jsonb_array_elements(frm.fields) LOOP
    IF NOT (f->>'visible')::boolean OR f->>'field_type' IN ('heading','info') THEN CONTINUE; END IF;
    v := p_answers->(f->>'id');
    s := v#>>'{}';
    IF v IS NULL OR v = 'null'::jsonb OR s = '' OR v = '[]'::jsonb THEN
      -- Special handling: if Pay Later and this is the payment screenshot field, skip required check
      IF (f->>'required')::boolean AND NOT (payment_mode = 'pay_later' AND f->>'id' = payment_ss_field_id) THEN
        RAISE EXCEPTION '% is required', f->>'label';
      END IF;
      CONTINUE;
    END IF;
    IF f->>'field_type' = 'number' THEN
      IF jsonb_typeof(v) <> 'number' THEN RAISE EXCEPTION 'Invalid number'; END IF;
      num := s::numeric;
      IF num < (f->>'min_number')::numeric OR num > (f->>'max_number')::numeric THEN RAISE EXCEPTION 'Number outside allowed range'; END IF;
    ELSIF f->>'field_type' = 'yes_no' THEN
      IF jsonb_typeof(v) <> 'boolean' THEN RAISE EXCEPTION 'Invalid yes/no answer'; END IF;
    ELSIF f->>'field_type' = 'checkboxes' THEN
      IF jsonb_typeof(v) <> 'array' OR jsonb_array_length(v) > 100 THEN RAISE EXCEPTION 'Invalid selections'; END IF;
      FOR choice IN SELECT value FROM jsonb_array_elements(v) LOOP
        IF NOT (f->'options' @> jsonb_build_array(choice)) THEN RAISE EXCEPTION 'Invalid option'; END IF;
      END LOOP;
    ELSE
      IF jsonb_typeof(v) <> 'string' OR char_length(s) > COALESCE((f->>'max_length')::integer, 10000) OR char_length(s) < COALESCE((f->>'min_length')::integer, 0) THEN
        RAISE EXCEPTION 'Invalid answer length';
      END IF;
      IF f->>'field_type' = 'email' AND (char_length(s) > 255 OR s !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN RAISE EXCEPTION 'Invalid email'; END IF;
      IF f->>'field_type' = 'phone' AND s !~ '^\+?[0-9 ()-]{7,25}$' THEN RAISE EXCEPTION 'Invalid phone'; END IF;
      IF f->>'field_type' = 'url' AND s !~ '^https?://[^[:space:]]+$' THEN RAISE EXCEPTION 'Invalid URL'; END IF;
      IF f->>'field_type' = 'date' THEN IF s !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Invalid date'; END IF; PERFORM s::date; END IF;
      IF f->>'field_type' IN ('select','radio') AND NOT (f->'options' @> jsonb_build_array(s)) THEN RAISE EXCEPTION 'Invalid option'; END IF;
      IF f->>'field_type' IN ('file','image') THEN
        IF auth.uid() IS NULL OR s !~ ('^'||auth.uid()::text||'/'||p_form_id::text||'/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$')
           OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='form-uploads' AND name=s AND (metadata->>'size')::bigint<=5242880 AND metadata->>'mimetype' IN ('application/pdf','image/png','image/jpeg','image/webp'))
        THEN RAISE EXCEPTION 'Invalid attachment'; END IF;
        IF f->>'field_type' = 'image' AND s ~ '\.pdf$' THEN RAISE EXCEPTION 'Image required'; END IF;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status, payment_method)
  VALUES (p_form_id, auth.uid(), email, p_answers, 'pending',
          CASE WHEN payment_mode = 'pay_now' THEN 'pending' ELSE 'unpaid' END,
          CASE WHEN payment_mode = 'pay_now' THEN 'online' ELSE 'pay_later' END)
  RETURNING id INTO sid;

  UPDATE public.forms SET registration_count = registration_count + 1 WHERE id = p_form_id;
  RETURN sid;
END; $$;

REVOKE ALL ON FUNCTION public.submit_registration_form(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_registration_form(uuid, jsonb, text) TO anon, authenticated;

-- decrement_form_registrations trigger
CREATE OR REPLACE FUNCTION public.decrement_form_registrations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.forms SET registration_count = GREATEST(0, registration_count - 1) WHERE id = OLD.form_id;
  RETURN OLD;
END; $$;

REVOKE ALL ON FUNCTION public.decrement_form_registrations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decrement_form_registrations() TO authenticated, service_role;

DROP TRIGGER IF EXISTS decrement_form_registration ON public.form_submissions;
CREATE TRIGGER decrement_form_registration
AFTER DELETE ON public.form_submissions
FOR EACH ROW EXECUTE FUNCTION public.decrement_form_registrations();

-- ============================================================================
-- 8. PUBLIC PARTICIPANTS LIST RPC (with profile avatar)
-- ============================================================================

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
  IF frm.id IS NULL THEN RAISE EXCEPTION 'Form not found'; END IF;
  IF frm.status NOT IN ('active', 'closed') THEN RAISE EXCEPTION 'Form is not public'; END IF;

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
        IF player_name IS NULL AND k ~* '(player\.?name|full\.?name|^name$)' AND length(trim(v)) > 0 THEN
          player_name := left(trim(v), 80);
        ELSIF in_game IS NULL AND k ~* '(in\.?game|ign|game\.?name|username)' AND length(trim(v)) > 0 THEN
          in_game := left(trim(v), 80);
        ELSIF game_id IS NULL AND k ~* '(game\.?id|uid|player\.?id)' AND length(trim(v)) > 0 THEN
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

    IF player_name IS NULL THEN player_name := 'Player ' || sn::text; END IF;
    pay := CASE WHEN lower(COALESCE(rec.payment_status, 'unpaid')) = 'paid' THEN 'Paid' ELSE 'Unpaid' END;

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
END; $$;

REVOKE ALL ON FUNCTION public.list_public_form_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_form_participants(uuid) TO anon, authenticated, service_role;

-- ============================================================================
-- 9. PAYMENT STATUS RPC
-- ============================================================================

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
  IF p_payment_status NOT IN ('unpaid', 'paid', 'pending') THEN
    RAISE EXCEPTION 'Invalid payment status';
  END IF;
  SELECT form_id INTO fid FROM public.form_submissions WHERE id = p_submission_id;
  IF fid IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF NOT public.can_manage_form(fid) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  UPDATE public.form_submissions SET payment_status = p_payment_status WHERE id = p_submission_id;
END; $$;

REVOKE ALL ON FUNCTION public.set_submission_payment_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_submission_payment_status(uuid, text) TO authenticated, service_role;

-- ============================================================================
-- 10. ADMIN MANUAL INSERT (for importing form players to tournaments)
-- ============================================================================

DROP FUNCTION IF EXISTS public.admin_insert_form_submission(uuid, text, jsonb, text);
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
  email_norm := lower(trim(COALESCE(p_email, '')));
  IF email_norm = '' THEN
    email_norm := 'manual+' || gen_random_uuid()::text || '@local';
  END IF;
  IF p_payment_status IS NULL OR p_payment_status NOT IN ('unpaid', 'paid', 'pending') THEN
    p_payment_status := 'unpaid';
  END IF;
  INSERT INTO public.form_submissions (form_id, user_id, user_email, submission_data, status, payment_status, payment_method)
  VALUES (p_form_id, NULL, email_norm, COALESCE(p_answers, '{}'::jsonb), 'pending', p_payment_status, 'manual')
  RETURNING id INTO sid;
  UPDATE public.forms SET registration_count = COALESCE(registration_count, 0) + 1 WHERE id = p_form_id;
  RETURN sid;
END; $$;

REVOKE ALL ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_insert_form_submission(uuid, text, jsonb, text) TO authenticated, service_role;

-- ============================================================================
-- 11. TOURNAMENT PARTICIPANT SYNC & ARCHIVE
-- ============================================================================

-- sync_participants_count
DROP FUNCTION IF EXISTS public.sync_participants_count();
CREATE OR REPLACE FUNCTION public.sync_participants_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid uuid;
BEGIN
  tid := COALESCE(NEW.tournament_id, OLD.tournament_id);
  UPDATE public.tournaments t
     SET participants_count = (
       SELECT COUNT(*) FROM public.tournament_participants p
       WHERE p.tournament_id = tid AND p.status = 'approved'
     )
  WHERE t.id = tid;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS participants_count_sync ON public.tournament_participants;
CREATE TRIGGER participants_count_sync
AFTER INSERT OR UPDATE OR DELETE ON public.tournament_participants
FOR EACH ROW EXECUTE FUNCTION public.sync_participants_count();

-- archive_completed_tournament
DROP FUNCTION IF EXISTS public.archive_completed_tournament();
CREATE OR REPLACE FUNCTION public.archive_completed_tournament()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  top record;
  names text[] := ARRAY[]::text[];
  yr integer := EXTRACT(year FROM COALESCE(NEW.ends_at, now()))::int;
  labels text[] := ARRAY['Champion','Runner-up','Third Place'];
  i integer := 1;
BEGIN
  IF NEW.status <> 'completed' OR COALESCE(OLD.status, 'upcoming') = 'completed' THEN
    RETURN NEW;
  END IF;

  FOR top IN
    SELECT player_name FROM public.tournament_standings
    WHERE tournament_id = NEW.id
    ORDER BY points DESC, goal_diff DESC, goals_for DESC, player_name ASC
    LIMIT 3
  LOOP
    names := ARRAY_APPEND(names, top.player_name);
  END LOOP;

  INSERT INTO public.tournament_history
    (tournament_name, winner, runner_up, third_place, year, banner_url, prize_pool, sort_order, source_tournament_id)
  VALUES (
    NEW.name,
    COALESCE(names[1], 'TBD'),
    names[2], names[3],
    yr, NEW.banner_url, NEW.prize_pool, 0, NEW.id
  )
  ON CONFLICT (source_tournament_id) DO UPDATE
    SET tournament_name = EXCLUDED.tournament_name,
        winner = EXCLUDED.winner,
        runner_up = EXCLUDED.runner_up,
        third_place = EXCLUDED.third_place,
        banner_url = EXCLUDED.banner_url,
        prize_pool = EXCLUDED.prize_pool;

  DELETE FROM public.hall_of_fame WHERE source_tournament_id = NEW.id;
  WHILE i <= LEAST(ARRAY_LENGTH(names, 1), 3) LOOP
    INSERT INTO public.hall_of_fame (player_name, achievement, tournament, year, sort_order, source_tournament_id)
    VALUES (names[i], labels[i], NEW.name, yr, (yr * 10) + i, NEW.id);
    i := i + 1;
  END LOOP;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tournament_completed_archive ON public.tournaments;
CREATE TRIGGER tournament_completed_archive
AFTER UPDATE OF status ON public.tournaments
FOR EACH ROW EXECUTE FUNCTION public.archive_completed_tournament();

-- ============================================================================
-- 12. ADMIN USER DELETION
-- ============================================================================

DROP FUNCTION IF EXISTS public.admin_delete_user(uuid);
CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'Only the owner can delete accounts';
  END IF;
  IF public.has_role(_user_id, 'owner') THEN
    RAISE EXCEPTION 'The owner account cannot be deleted';
  END IF;
  DELETE FROM auth.users WHERE id = _user_id;
END $$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

-- ============================================================================
-- 13. NOTIFY ADMINS RPC
-- ============================================================================

DROP FUNCTION IF EXISTS public.notify_admins(text, text, text);
CREATE OR REPLACE FUNCTION public.notify_admins(_title text, _body text, _link text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  admin_ids uuid[];
BEGIN
  SELECT ARRAY_AGG(user_id) INTO admin_ids
  FROM public.user_roles
  WHERE role IN ('owner','admin','moderator');
  IF admin_ids IS NULL OR ARRAY_LENGTH(admin_ids, 1) = 0 THEN
    RETURN;
  END IF;
  INSERT INTO public.notifications (user_id, title, body, type, link)
  SELECT unnest(admin_ids), _title, _body, 'admin', _link;
END; $$;

REVOKE ALL ON FUNCTION public.notify_admins(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_admins(text, text, text) TO authenticated, service_role;

-- ============================================================================
-- 14. GRANTS
-- ============================================================================

GRANT SELECT ON public.profiles TO anon, authenticated;
GRANT INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

GRANT SELECT ON public.user_roles TO authenticated;
GRANT INSERT, DELETE ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

DO $$
DECLARE t text;
BEGIN
  FOR t IN ARRAY[
    'site_settings','tournaments','announcements','hall_of_fame',
    'tournament_history','gallery','sponsors','community_links',
    'owner_info','moderators','organizers','organizer_members',
    'organizer_followers','organizer_invitations','tournament_participants',
    'matches','matchdays','forms','form_submissions','form_fields',
    'match_submissions','notifications'
  ] LOOP
    EXECUTE FORMAT('GRANT SELECT ON public.%I TO anon, authenticated;', t);
    EXECUTE FORMAT('GRANT INSERT, UPDATE, DELETE ON public.%I TO authenticated;', t);
    EXECUTE FORMAT('GRANT ALL ON public.%I TO service_role;', t);
  END LOOP;
END $$;

-- Special grants for form_submissions
GRANT SELECT, DELETE ON public.form_submissions TO authenticated;
GRANT UPDATE (status, payment_status, submission_data, user_email, payment_method, payment_screenshot_url) ON public.form_submissions TO authenticated;
GRANT ALL ON public.form_submissions TO service_role;

-- ============================================================================
-- 15. RLS POLICIES
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hall_of_fame ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gallery ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sponsors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_info ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matchdays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles
DROP POLICY IF EXISTS "profiles read" ON public.profiles;
CREATE POLICY "profiles read" ON public.profiles FOR SELECT USING (true);
DROP POLICY IF EXISTS "profiles insert self" ON public.profiles;
CREATE POLICY "profiles insert self" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles update self" ON public.profiles;
CREATE POLICY "profiles update self" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- User Roles
DROP POLICY IF EXISTS "roles read" ON public.user_roles;
CREATE POLICY "roles read" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'owner'));
DROP POLICY IF EXISTS "roles owner insert" ON public.user_roles;
CREATE POLICY "roles owner insert" ON public.user_roles FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'owner'));
DROP POLICY IF EXISTS "roles owner delete" ON public.user_roles;
CREATE POLICY "roles owner delete" ON public.user_roles FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'owner'));

-- Tournaments (public read, admin write)
DROP POLICY IF EXISTS "tournaments read" ON public.tournaments;
CREATE POLICY "tournaments read" ON public.tournaments FOR SELECT USING (true);
DROP POLICY IF EXISTS "tournaments admin ins" ON public.tournaments;
CREATE POLICY "tournaments admin ins" ON public.tournaments FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "tournaments admin upd" ON public.tournaments;
CREATE POLICY "tournaments admin upd" ON public.tournaments FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "tournaments admin del" ON public.tournaments;
CREATE POLICY "tournaments admin del" ON public.tournaments FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Announcements, Hall of Fame, Tournament History, Gallery, Sponsors, Community Links, Owner Info, Moderators
DO $$
DECLARE t text;
BEGIN
  FOR t IN ARRAY['announcements','hall_of_fame','tournament_history','gallery','sponsors','community_links','owner_info','moderators'] LOOP
    EXECUTE FORMAT('DROP POLICY IF EXISTS "%s read" ON public.%I;', t, t);
    EXECUTE FORMAT('CREATE POLICY "%s read" ON public.%I FOR SELECT USING (true);', t, t);
    EXECUTE FORMAT('DROP POLICY IF EXISTS "%s admin ins" ON public.%I;', t, t);
    EXECUTE FORMAT('CREATE POLICY "%s admin ins" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));', t, t);
    EXECUTE FORMAT('DROP POLICY IF EXISTS "%s admin upd" ON public.%I;', t, t);
    EXECUTE FORMAT('CREATE POLICY "%s admin upd" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));', t, t);
    EXECUTE FORMAT('DROP POLICY IF EXISTS "%s admin del" ON public.%I;', t, t);
    EXECUTE FORMAT('CREATE POLICY "%s admin del" ON public.%I FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));', t, t);
  END LOOP;
END $$;

-- Organizers
DROP POLICY IF EXISTS "Public can read active organizers" ON public.organizers;
CREATE POLICY "Public can read active organizers" ON public.organizers FOR SELECT USING (status = 'active');
DROP POLICY IF EXISTS "organizers admin ins" ON public.organizers;
CREATE POLICY "organizers admin ins" ON public.organizers FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "organizers admin upd" ON public.organizers;
CREATE POLICY "organizers admin upd" ON public.organizers FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "organizers admin del" ON public.organizers;
CREATE POLICY "organizers admin del" ON public.organizers FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Organizer Members
DROP POLICY IF EXISTS "Users read own organizer membership" ON public.organizer_members;
CREATE POLICY "Users read own organizer membership" ON public.organizer_members FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "organizer_members admin ins" ON public.organizer_members;
CREATE POLICY "organizer_members admin ins" ON public.organizer_members FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "organizer_members admin upd" ON public.organizer_members;
CREATE POLICY "organizer_members admin upd" ON public.organizer_members FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "organizer_members admin del" ON public.organizer_members;
CREATE POLICY "organizer_members admin del" ON public.organizer_members FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Organizer Followers
DROP POLICY IF EXISTS "Users manage own follows" ON public.organizer_followers;
CREATE POLICY "Users manage own follows" ON public.organizer_followers FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Public read follower counts via select" ON public.organizer_followers;
CREATE POLICY "Public read follower counts via select" ON public.organizer_followers FOR SELECT USING (true);

-- Organizer Invitations
DROP POLICY IF EXISTS "organizer_invitations read" ON public.organizer_invitations;
CREATE POLICY "organizer_invitations read" ON public.organizer_invitations FOR SELECT TO authenticated USING (auth.uid() = invited_by OR auth.uid() = (SELECT owner_user_id FROM public.organizers WHERE id = organizer_id));
DROP POLICY IF EXISTS "organizer_invitations admin" ON public.organizer_invitations;
CREATE POLICY "organizer_invitations admin" ON public.organizer_invitations FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- Tournament Participants
DROP POLICY IF EXISTS "participants read" ON public.tournament_participants;
CREATE POLICY "participants read" ON public.tournament_participants FOR SELECT USING (true);
DROP POLICY IF EXISTS "participants self register" ON public.tournament_participants;
CREATE POLICY "participants self register" ON public.tournament_participants FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "participants admin upd" ON public.tournament_participants;
CREATE POLICY "participants admin upd" ON public.tournament_participants FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "participants delete" ON public.tournament_participants;
CREATE POLICY "participants delete" ON public.tournament_participants FOR DELETE TO authenticated USING (public.is_admin(auth.uid()) OR auth.uid() = user_id);

-- Matches
DROP POLICY IF EXISTS "matches read" ON public.matches;
CREATE POLICY "matches read" ON public.matches FOR SELECT USING (true);
DROP POLICY IF EXISTS "matches admin ins" ON public.matches;
CREATE POLICY "matches admin ins" ON public.matches FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "matches admin upd" ON public.matches;
CREATE POLICY "matches admin upd" ON public.matches FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "matches admin del" ON public.matches;
CREATE POLICY "matches admin del" ON public.matches FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Matchdays
DROP POLICY IF EXISTS "matchdays read" ON public.matchdays;
CREATE POLICY "matchdays read" ON public.matchdays FOR SELECT USING (true);
DROP POLICY IF EXISTS "matchdays admin ins" ON public.matchdays;
CREATE POLICY "matchdays admin ins" ON public.matchdays FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "matchdays admin upd" ON public.matchdays;
CREATE POLICY "matchdays admin upd" ON public.matchdays FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "matchdays admin del" ON public.matchdays;
CREATE POLICY "matchdays admin del" ON public.matchdays FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- Forms
DROP POLICY IF EXISTS forms_published ON public.forms;
CREATE POLICY forms_published ON public.forms FOR SELECT TO anon, authenticated USING (status IN ('active','closed'));
DROP POLICY IF EXISTS forms_own_drafts ON public.forms;
CREATE POLICY forms_own_drafts ON public.forms FOR SELECT TO authenticated USING (status = 'draft' AND public.can_manage_registration_forms(organizer_id));
DROP POLICY IF EXISTS forms_manage ON public.forms;
CREATE POLICY forms_manage ON public.forms FOR ALL TO authenticated USING (public.can_manage_registration_forms(organizer_id)) WITH CHECK (public.can_manage_registration_forms(organizer_id));

-- Form Submissions
DROP POLICY IF EXISTS submissions_read ON public.form_submissions;
CREATE POLICY submissions_read ON public.form_submissions FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.can_manage_form(form_id));
DROP POLICY IF EXISTS submissions_update ON public.form_submissions;
CREATE POLICY submissions_update ON public.form_submissions FOR UPDATE TO authenticated USING (public.can_manage_form(form_id)) WITH CHECK (public.can_manage_form(form_id));
DROP POLICY IF EXISTS submissions_delete ON public.form_submissions;
CREATE POLICY submissions_delete ON public.form_submissions FOR DELETE TO authenticated USING (public.can_manage_form(form_id));

-- Form Fields
DROP POLICY IF EXISTS fields_read ON public.form_fields;
CREATE POLICY fields_read ON public.form_fields FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM public.forms WHERE id = form_id));

-- Match Submissions
DROP POLICY IF EXISTS "match_submissions read" ON public.match_submissions;
CREATE POLICY "match_submissions read" ON public.match_submissions FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "match_submissions insert" ON public.match_submissions;
CREATE POLICY "match_submissions insert" ON public.match_submissions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "match_submissions admin upd" ON public.match_submissions;
CREATE POLICY "match_submissions admin upd" ON public.match_submissions FOR UPDATE TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- Notifications
DROP POLICY IF EXISTS "notifications read self" ON public.notifications;
CREATE POLICY "notifications read self" ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "notifications insert admin" ON public.notifications;
CREATE POLICY "notifications insert admin" ON public.notifications FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "notifications update self" ON public.notifications;
CREATE POLICY "notifications update self" ON public.notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- 16. STORAGE BUCKETS & POLICIES
-- ============================================================================

-- uploads bucket (public)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('uploads', 'uploads', true, 5242880, ARRAY['image/png','image/jpeg','image/webp','image/gif','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = COALESCE(storage.buckets.file_size_limit, EXCLUDED.file_size_limit);

DROP POLICY IF EXISTS uploads_public_read ON storage.objects;
CREATE POLICY uploads_public_read ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'uploads');
DROP POLICY IF EXISTS uploads_auth_insert ON storage.objects;
CREATE POLICY uploads_auth_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'uploads' AND (storage.foldername(name))[1] = 'forms');
DROP POLICY IF EXISTS uploads_auth_update ON storage.objects;
CREATE POLICY uploads_auth_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'uploads' AND (storage.foldername(name))[1] = 'forms');
DROP POLICY IF EXISTS uploads_auth_delete ON storage.objects;
CREATE POLICY uploads_auth_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'uploads' AND (storage.foldername(name))[1] = 'forms');

-- form-uploads bucket (private)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('form-uploads', 'form-uploads', false, 5242880, ARRAY['image/png','image/jpeg','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = COALESCE(storage.buckets.file_size_limit, EXCLUDED.file_size_limit);

DROP POLICY IF EXISTS form_upload_insert ON storage.objects;
CREATE POLICY form_upload_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'form-uploads');
DROP POLICY IF EXISTS form_upload_read ON storage.objects;
CREATE POLICY form_upload_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'form-uploads');

-- efn-public bucket (legacy)
INSERT INTO storage.buckets (id, name, public) VALUES ('efn-public', 'efn-public', true)
ON CONFLICT (id) DO UPDATE SET public = true;
DROP POLICY IF EXISTS "efn read" ON storage.objects;
CREATE POLICY "efn read" ON storage.objects FOR SELECT USING (bucket_id = 'efn-public');
DROP POLICY IF EXISTS "efn upload" ON storage.objects;
CREATE POLICY "efn upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'efn-public');
DROP POLICY IF EXISTS "efn update" ON storage.objects;
CREATE POLICY "efn update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'efn-public' AND (owner = auth.uid() OR public.is_admin(auth.uid()))) WITH CHECK (bucket_id = 'efn-public');
DROP POLICY IF EXISTS "efn delete" ON storage.objects;
CREATE POLICY "efn delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'efn-public' AND (owner = auth.uid() OR public.is_admin(auth.uid())));

-- ============================================================================
-- 17. SEED DEFAULT ORGANIZER
-- ============================================================================

INSERT INTO public.organizers (slug, name, tagline, description, status, is_verified, contact_email)
VALUES ('efootball-nepal', 'eFootball Nepal', 'The official home of competitive eFootball in Nepal', 'Tournaments, community, hall of fame, and esports updates for Nepal.', 'active', true, 'aashish46ak@gmail.com')
ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, tagline = EXCLUDED.tagline, status = 'active', is_verified = true, updated_at = now();

UPDATE public.tournaments t SET organizer_id = o.id FROM public.organizers o WHERE o.slug = 'efootball-nepal' AND t.organizer_id IS NULL;

-- ============================================================================
-- 18. FINAL SCHEMA RELOAD NOTIFICATION
-- ============================================================================

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Verification queries (run after to confirm)
-- SELECT 'organizers' AS tbl, count(*) FROM public.organizers
-- UNION ALL SELECT 'forms', count(*) FROM public.forms
-- UNION ALL SELECT 'form_submissions', count(*) FROM public.form_submissions
-- UNION ALL SELECT 'tournaments', count(*) FROM public.tournaments
-- UNION ALL SELECT 'tournament_participants', count(*) FROM public.tournament_participants
-- UNION ALL SELECT 'matches', count(*) FROM public.matches
-- UNION ALL SELECT 'matchdays', count(*) FROM public.matchdays;