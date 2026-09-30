-- 48: Fix Supabase Security Advisor CRITICAL — Security Definer Views
-- Views: public.tournament_standings, public.public_member_roles, public.public_members
--
-- Problem: these views run with the privileges of the view *owner* (postgres),
-- not the querying user, which bypasses the querier's RLS.
-- Fix: recreate with security_invoker = true (Postgres 15+ / modern Supabase).
--
-- Run once in: Supabase Dashboard → SQL Editor → New query → Run

-- ═══════════════════════════════════════════════════════════════════════════
-- 1) tournament_standings
-- ═══════════════════════════════════════════════════════════════════════════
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

-- ═══════════════════════════════════════════════════════════════════════════
-- 2) public_member_roles (moderator badge lookup only)
-- ═══════════════════════════════════════════════════════════════════════════
DROP VIEW IF EXISTS public.public_member_roles CASCADE;

CREATE VIEW public.public_member_roles
WITH (security_invoker = true)
AS
SELECT user_id, role
FROM public.user_roles
WHERE role = 'moderator';

GRANT SELECT ON public.public_member_roles TO anon, authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3) public_members (public profile directory)
-- ═══════════════════════════════════════════════════════════════════════════
DROP VIEW IF EXISTS public.public_members CASCADE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'is_suspended'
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

-- Verify (optional): should show security_invoker = true
-- SELECT relname, reloptions FROM pg_class WHERE relname IN
--   ('tournament_standings','public_member_roles','public_members');

DO $$ BEGIN
  RAISE NOTICE '48-fix-security-definer-views applied — advisor CRITICAL should clear after refresh';
END $$;
