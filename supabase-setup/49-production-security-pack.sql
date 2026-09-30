-- =============================================================================
-- NepARENA PRODUCTION SECURITY PACK (single run)
-- Project: jssexmnwpwjzkqxkevqf
-- Safe to re-run. Does NOT delete user/tournament data.
-- Run in: Supabase → SQL Editor → New query → Paste all → Run
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- A) Helpers (platform super-admin + org staff)
-- ─────────────────────────────────────────────────────────────────────────────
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

REVOKE ALL ON FUNCTION public.is_platform_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;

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

CREATE OR REPLACE FUNCTION public.tournament_organizer_id(p_tournament_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organizer_id FROM public.tournaments WHERE id = p_tournament_id;
$$;

GRANT EXECUTE ON FUNCTION public.is_organizer_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_organizer_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tournament_organizer_id(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- B) Fix SECURITY DEFINER views → security_invoker (Advisor CRITICAL)
-- ─────────────────────────────────────────────────────────────────────────────
DROP VIEW IF EXISTS public.tournament_standings CASCADE;
CREATE VIEW public.tournament_standings
WITH (security_invoker = true)
AS
WITH played AS (
  SELECT tournament_id, home_id AS pid, home_score AS gf, away_score AS ga
  FROM public.matches WHERE played
  UNION ALL
  SELECT tournament_id, away_id AS pid, away_score AS gf, home_score AS ga
  FROM public.matches WHERE played
)
SELECT
  p.id AS participant_id,
  p.tournament_id,
  p.player_name,
  p.club,
  count(pl.pid) AS played,
  count(*) FILTER (WHERE pl.gf > pl.ga) AS won,
  count(*) FILTER (WHERE pl.gf = pl.ga) AS drawn,
  count(*) FILTER (WHERE pl.gf < pl.ga) AS lost,
  coalesce(sum(pl.gf), 0) AS goals_for,
  coalesce(sum(pl.ga), 0) AS goals_against,
  coalesce(sum(pl.gf), 0) - coalesce(sum(pl.ga), 0) AS goal_diff,
  (count(*) FILTER (WHERE pl.gf > pl.ga)) * 3
    + (count(*) FILTER (WHERE pl.gf = pl.ga)) AS points
FROM public.tournament_participants p
LEFT JOIN played pl ON pl.pid = p.id
WHERE p.status = 'approved'
GROUP BY p.id, p.tournament_id, p.player_name, p.club;

GRANT SELECT ON public.tournament_standings TO anon, authenticated, service_role;

DROP VIEW IF EXISTS public.public_member_roles CASCADE;
CREATE VIEW public.public_member_roles
WITH (security_invoker = true)
AS
SELECT user_id, role FROM public.user_roles WHERE role = 'moderator';

GRANT SELECT ON public.public_member_roles TO anon, authenticated, service_role;

DROP VIEW IF EXISTS public.public_members CASCADE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_suspended'
  ) THEN
    EXECUTE $v$
      CREATE VIEW public.public_members
      WITH (security_invoker = true)
      AS
      SELECT id, username, full_name, avatar_url, favourite_club, bio, country, created_at
      FROM public.profiles
      WHERE coalesce(is_suspended, false) = false
    $v$;
  ELSE
    EXECUTE $v$
      CREATE VIEW public.public_members
      WITH (security_invoker = true)
      AS
      SELECT id, username, full_name, avatar_url, favourite_club, bio, country, created_at
      FROM public.profiles
    $v$;
  END IF;
END $$;

GRANT SELECT ON public.public_members TO anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- C) Enable RLS on core tables (idempotent)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles','user_roles','organizers','organizer_members','organizer_followers',
    'tournaments','tournament_participants','matches','tournament_history',
    'posts','post_likes','post_comments','notifications',
    'dm_conversations','dm_members','dm_messages',
    'security_audit_log','push_subscriptions',
    'community_links','gallery','announcements','hall_of_fame',
    'sponsors','site_settings','owner_info','moderators',
    'organizer_applications','organizer_requests'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- D) Posts: media columns + insert/delete policies
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_url text;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS is_platform boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "posts_select" ON public.posts;
CREATE POLICY "posts_select" ON public.posts
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "posts_insert" ON public.posts;
CREATE POLICY "posts_insert" ON public.posts
  FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "posts_update_own" ON public.posts;
CREATE POLICY "posts_update_own" ON public.posts
  FOR UPDATE TO authenticated
  USING (author_id = auth.uid() OR public.is_platform_super_admin())
  WITH CHECK (author_id = auth.uid() OR public.is_platform_super_admin());

DROP POLICY IF EXISTS "posts_delete_own" ON public.posts;
CREATE POLICY "posts_delete_own" ON public.posts
  FOR DELETE TO authenticated
  USING (author_id = auth.uid());

DROP POLICY IF EXISTS "posts_delete_platform_admin" ON public.posts;
CREATE POLICY "posts_delete_platform_admin" ON public.posts
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

CREATE OR REPLACE FUNCTION public.admin_delete_post(p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  DELETE FROM public.posts WHERE id = p_post_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_post(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_post(uuid) TO authenticated;

-- Likes / comments
DROP POLICY IF EXISTS "likes_select" ON public.post_likes;
CREATE POLICY "likes_select" ON public.post_likes
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "likes_insert" ON public.post_likes;
CREATE POLICY "likes_insert" ON public.post_likes
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "likes_delete" ON public.post_likes;
CREATE POLICY "likes_delete" ON public.post_likes
  FOR DELETE TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "comments_select" ON public.post_comments;
CREATE POLICY "comments_select" ON public.post_comments
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "comments_insert" ON public.post_comments;
CREATE POLICY "comments_insert" ON public.post_comments
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "comments_delete_own" ON public.post_comments;
CREATE POLICY "comments_delete_own" ON public.post_comments
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_super_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- E) Profiles & roles
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "profiles read" ON public.profiles;
CREATE POLICY "profiles read" ON public.profiles
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "profiles insert self" ON public.profiles;
CREATE POLICY "profiles insert self" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles update self" ON public.profiles;
CREATE POLICY "profiles update self" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_platform_super_admin())
  WITH CHECK (auth.uid() = id OR public.is_platform_super_admin());

-- Nobody can self-elevate roles via client except super-admin RPCs
DROP POLICY IF EXISTS "roles read" ON public.user_roles;
CREATE POLICY "roles read" ON public.user_roles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_platform_super_admin());

DROP POLICY IF EXISTS "roles owner insert" ON public.user_roles;
CREATE POLICY "roles owner insert" ON public.user_roles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

DROP POLICY IF EXISTS "roles owner delete" ON public.user_roles;
CREATE POLICY "roles owner delete" ON public.user_roles
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- F) Audit log (no public write/read; super-admin select only)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.security_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  meta jsonb DEFAULT '{}'::jsonb,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS security_audit_log_created_idx
  ON public.security_audit_log (created_at DESC);

ALTER TABLE public.security_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_select_super" ON public.security_audit_log;
CREATE POLICY "audit_select_super" ON public.security_audit_log
  FOR SELECT TO authenticated
  USING (public.is_platform_super_admin());

-- No INSERT/UPDATE/DELETE policies for authenticated → blocked for clients

-- ─────────────────────────────────────────────────────────────────────────────
-- G) Notifications — own only
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='notifications') THEN
    EXECUTE 'DROP POLICY IF EXISTS "notif_select_own" ON public.notifications';
    EXECUTE $p$
      CREATE POLICY "notif_select_own" ON public.notifications
        FOR SELECT TO authenticated USING (user_id = auth.uid())
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "notif_update_own" ON public.notifications';
    EXECUTE $p$
      CREATE POLICY "notif_update_own" ON public.notifications
        FOR UPDATE TO authenticated
        USING (user_id = auth.uid())
        WITH CHECK (user_id = auth.uid())
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "notif_delete_own" ON public.notifications';
    EXECUTE $p$
      CREATE POLICY "notif_delete_own" ON public.notifications
        FOR DELETE TO authenticated USING (user_id = auth.uid())
    $p$;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- H) Storage buckets + policies (avatars / public / media)
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('public', 'public', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('media', 'media', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DO $$ BEGIN
  CREATE POLICY "storage_public_read" ON storage.objects
    FOR SELECT TO anon, authenticated
    USING (bucket_id IN ('avatars','public','media'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "storage_auth_upload" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id IN ('avatars','public','media'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "storage_auth_update_own" ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id IN ('avatars','public','media') AND owner = auth.uid())
    WITH CHECK (bucket_id IN ('avatars','public','media') AND owner = auth.uid());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "storage_auth_delete_own" ON storage.objects
    FOR DELETE TO authenticated
    USING (
      bucket_id IN ('avatars','public','media')
      AND (owner = auth.uid() OR public.is_platform_super_admin())
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- I) Lock down dangerous function execute from anon
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    BEGIN
      EXECUTE format(
        'REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon',
        r.nspname, r.proname, r.args
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- J) Organizer applications — user can only see/insert own
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='organizer_applications') THEN
    EXECUTE 'DROP POLICY IF EXISTS "oa_select_own" ON public.organizer_applications';
    EXECUTE $p$
      CREATE POLICY "oa_select_own" ON public.organizer_applications
        FOR SELECT TO authenticated
        USING (user_id = auth.uid() OR public.is_platform_super_admin())
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "oa_insert_own" ON public.organizer_applications';
    EXECUTE $p$
      CREATE POLICY "oa_insert_own" ON public.organizer_applications
        FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid())
    $p$;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='organizer_requests') THEN
    EXECUTE 'DROP POLICY IF EXISTS "or_select_own" ON public.organizer_requests';
    EXECUTE $p$
      CREATE POLICY "or_select_own" ON public.organizer_requests
        FOR SELECT TO authenticated
        USING (user_id = auth.uid() OR public.is_platform_super_admin())
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "or_insert_own" ON public.organizer_requests';
    EXECUTE $p$
      CREATE POLICY "or_insert_own" ON public.organizer_requests
        FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid())
    $p$;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- K) Push subscriptions — own only
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='push_subscriptions') THEN
    EXECUTE 'DROP POLICY IF EXISTS "push_select_own" ON public.push_subscriptions';
    EXECUTE $p$
      CREATE POLICY "push_select_own" ON public.push_subscriptions
        FOR SELECT TO authenticated USING (auth.uid() = user_id)
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "push_upsert_own" ON public.push_subscriptions';
    EXECUTE $p$
      CREATE POLICY "push_upsert_own" ON public.push_subscriptions
        FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "push_update_own" ON public.push_subscriptions';
    EXECUTE $p$
      CREATE POLICY "push_update_own" ON public.push_subscriptions
        FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE 'DROP POLICY IF EXISTS "push_delete_own" ON public.push_subscriptions';
    EXECUTE $p$
      CREATE POLICY "push_delete_own" ON public.push_subscriptions
        FOR DELETE TO authenticated USING (auth.uid() = user_id)
    $p$;
  END IF;
END $$;

DO $$ BEGIN
  RAISE NOTICE 'NepARENA production security pack applied successfully.';
END $$;
