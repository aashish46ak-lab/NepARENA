-- ============================================================================
-- NepARENA — 65 · matches.meta (Valorant map veto & series metadata)
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 60.
-- Stores per-match extras such as the Valorant map-veto sequence:
--   meta = { "veto": { "bans": [...], "picks": [...], "decider": "...", "bestOf": 3 } }
-- Existing matches RLS continues to govern rows; column addition only.
-- ============================================================================
BEGIN;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.matches.meta IS
  'Per-match metadata (e.g. Valorant map veto sequence, series info).';

COMMIT;
