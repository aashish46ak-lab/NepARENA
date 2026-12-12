-- ============================================================================
-- NepARENA — 63 · optional tournament tag on posts
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 62.
-- Lets the post composer tag a tournament; feed cards then link to it.
-- Existing posts RLS (author/platform rules) continues to govern rows;
-- this migration only adds a nullable FK column + index.
-- ============================================================================
BEGIN;

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS tournament_id uuid
  REFERENCES public.tournaments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS posts_tournament_id_idx
  ON public.posts (tournament_id)
  WHERE tournament_id IS NOT NULL;

COMMENT ON COLUMN public.posts.tournament_id IS
  'Optional tournament this post is about (composer tag). NULL for untagged posts.';

COMMIT;
