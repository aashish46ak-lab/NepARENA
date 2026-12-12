-- ============================================================================
-- NepARENA — MASTER SQL PRODUCTION AUDIT (Valorant double-elimination)
-- Consolidated copy of 60-valorant-double-elim.sql for production audits.
-- Run order on a fresh database:
--   51-59 (existing setup) -> 60-organizer-isolation -> 61 -> 62 -> 63
--   -> 64 -> 65 -> 66 -> 67 -> 68 -> 60-valorant-double-elim (this file's twin)
-- This file is idempotent and safe to re-run standalone.
-- ============================================================================
-- ============================================================================
-- NepARENA — 60-valorant · Valorant modes + Double Elimination schema & RPC
--
-- Fully idempotent (ADD COLUMN IF NOT EXISTS / DROP … IF EXISTS /
-- CREATE OR REPLACE). Safe to re-run. Run in Supabase SQL Editor AFTER
-- 60-organizer-isolation-forms-hardening.sql (needs is_organizer_admin /
-- is_platform_super_admin helpers from that file).
--
-- IMPORTANT: this file intentionally shares the "60-" prefix with the
-- organizer-isolation migration; run the isolation one first.
-- ============================================================================
BEGIN;

-- ── 1) Tournaments: mode / size / bracket format / reset flag ─────────────
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS game_mode TEXT DEFAULT '5v5_standard',
  ADD COLUMN IF NOT EXISTS team_size INT NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS bracket_format TEXT NOT NULL DEFAULT 'double_elimination',
  ADD COLUMN IF NOT EXISTS grand_final_reset BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS winner_participant_id UUID
    REFERENCES public.tournament_participants(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.tournaments DROP CONSTRAINT IF EXISTS tournaments_game_mode_check;
  ALTER TABLE public.tournaments
    ADD CONSTRAINT tournaments_game_mode_check
    CHECK (game_mode IN ('5v5_standard', '2v2_skirmish', '1v1_skirmish'));
EXCEPTION WHEN others THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.tournaments DROP CONSTRAINT IF EXISTS tournaments_team_size_check;
  ALTER TABLE public.tournaments
    ADD CONSTRAINT tournaments_team_size_check
    CHECK (team_size BETWEEN 1 AND 5);
EXCEPTION WHEN others THEN NULL;
END $$;

COMMENT ON COLUMN public.tournaments.game_mode IS 'Valorant mode: 5v5_standard | 2v2_skirmish | 1v1_skirmish (other games: unused).';
COMMENT ON COLUMN public.tournaments.team_size IS 'Players per team (5 / 2 / 1 for Valorant modes).';
COMMENT ON COLUMN public.tournaments.bracket_format IS 'Bracket system key, e.g. double_elimination.';
COMMENT ON COLUMN public.tournaments.grand_final_reset IS 'True = grand final reset match when lower-bracket champion wins the first final.';

-- ── 2) Participants + form_submissions: Riot identity ─────────────────────
ALTER TABLE public.tournament_participants
  ADD COLUMN IF NOT EXISTS riot_id TEXT,
  ADD COLUMN IF NOT EXISTS riot_username TEXT,
  ADD COLUMN IF NOT EXISTS riot_tag TEXT,
  ADD COLUMN IF NOT EXISTS team_name TEXT,
  ADD COLUMN IF NOT EXISTS roster JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.form_submissions
  ADD COLUMN IF NOT EXISTS riot_id TEXT,
  ADD COLUMN IF NOT EXISTS riot_username TEXT,
  ADD COLUMN IF NOT EXISTS riot_tag TEXT,
  ADD COLUMN IF NOT EXISTS team_name TEXT,
  ADD COLUMN IF NOT EXISTS roster JSONB NOT NULL DEFAULT '[]'::jsonb;

-- One Riot ID may only register once per tournament.
CREATE UNIQUE INDEX IF NOT EXISTS tournament_participants_riot_uidx
  ON public.tournament_participants (tournament_id, riot_id)
  WHERE riot_id IS NOT NULL AND riot_id <> '';

CREATE INDEX IF NOT EXISTS tournament_participants_team_idx
  ON public.tournament_participants (tournament_id, team_name);

-- ── 3) Matches: double-elimination pointers ───────────────────────────────
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS bracket_section TEXT NOT NULL DEFAULT 'upper',
  ADD COLUMN IF NOT EXISTS round_label TEXT,
  ADD COLUMN IF NOT EXISTS is_bye BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS winner_id UUID
    REFERENCES public.tournament_participants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_winner_match_id UUID
    REFERENCES public.matches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_winner_slot SMALLINT,
  ADD COLUMN IF NOT EXISTS next_loser_match_id UUID
    REFERENCES public.matches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_loser_slot SMALLINT;

DO $$ BEGIN
  ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_bracket_section_check;
  ALTER TABLE public.matches
    ADD CONSTRAINT matches_bracket_section_check
    CHECK (bracket_section IN ('upper', 'lower', 'upper_final', 'lower_final', 'grand_final', 'grand_final_reset'));
EXCEPTION WHEN others THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_next_winner_slot_check;
  ALTER TABLE public.matches
    ADD CONSTRAINT matches_next_winner_slot_check
    CHECK (next_winner_slot IS NULL OR next_winner_slot IN (1, 2));
EXCEPTION WHEN others THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_next_loser_slot_check;
  ALTER TABLE public.matches
    ADD CONSTRAINT matches_next_loser_slot_check
    CHECK (next_loser_slot IS NULL OR next_loser_slot IN (1, 2));
EXCEPTION WHEN others THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS matches_bracket_section_idx
  ON public.matches (tournament_id, bracket_section, round, position);

COMMENT ON COLUMN public.matches.bracket_section IS 'upper | lower | upper_final | lower_final | grand_final | grand_final_reset';
COMMENT ON COLUMN public.matches.next_winner_match_id IS 'Match the winner advances into (slot 1=home, 2=away).';
COMMENT ON COLUMN public.matches.next_loser_match_id IS 'Lower-bracket match the loser drops into (slot 1=home, 2=away).';

-- ── 4) Atomic double-elimination advance RPC ──────────────────────────────
-- Verifies organizer staff (is_organizer_admin covers owner_user_id +
-- owner/admin members + platform super admin from migration 60),
-- validates the winner is a participant of this match, stores scores,
-- places winner/loser into their next matches (overwriting cleanly when
-- a result is corrected), and completes the tournament + champion when
-- the grand final (or its reset) finishes.
DROP FUNCTION IF EXISTS public.advance_double_elim_match(uuid, uuid, int, int);
CREATE OR REPLACE FUNCTION public.advance_double_elim_match(
  p_match_id uuid,
  p_winner_participant_id uuid,
  p_player1_score int DEFAULT NULL,
  p_player2_score int DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m public.matches%ROWTYPE;
  t public.tournaments%ROWTYPE;
  v_loser_id uuid;
  v_needs_reset boolean := false;
BEGIN
  SELECT * INTO m FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found';
  END IF;

  SELECT * INTO t FROM public.tournaments WHERE id = m.tournament_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament not found';
  END IF;

  IF NOT (public.is_platform_super_admin() OR public.is_organizer_admin(t.organizer_id)) THEN
    RAISE EXCEPTION 'Forbidden: only the organizer can advance this match';
  END IF;

  IF p_winner_participant_id IS NULL
     OR (p_winner_participant_id <> m.home_id AND p_winner_participant_id <> m.away_id) THEN
    RAISE EXCEPTION 'Winner must be player 1 or player 2 in this match';
  END IF;

  v_loser_id := CASE
    WHEN p_winner_participant_id = m.home_id THEN m.away_id
    ELSE m.home_id
  END;

  UPDATE public.matches
  SET played = true,
      status = 'completed',
      home_score = coalesce(p_player1_score, home_score),
      away_score = coalesce(p_player2_score, away_score),
      winner_id = p_winner_participant_id,
      updated_at = now()
  WHERE id = m.id;

  -- Winner advances (direct assignment = clean overwrite on correction).
  IF m.next_winner_match_id IS NOT NULL AND m.next_winner_slot IS NOT NULL THEN
    UPDATE public.matches
    SET home_id = CASE WHEN m.next_winner_slot = 1 THEN p_winner_participant_id ELSE home_id END,
        away_id = CASE WHEN m.next_winner_slot = 2 THEN p_winner_participant_id ELSE away_id END,
        updated_at = now()
    WHERE id = m.next_winner_match_id;
  END IF;

  -- Loser drops (upper-bracket losers only have next_loser wired).
  IF m.next_loser_match_id IS NOT NULL AND m.next_loser_slot IS NOT NULL AND v_loser_id IS NOT NULL THEN
    UPDATE public.matches
    SET home_id = CASE WHEN m.next_loser_slot = 1 THEN v_loser_id ELSE home_id END,
        away_id = CASE WHEN m.next_loser_slot = 2 THEN v_loser_id ELSE away_id END,
        updated_at = now()
    WHERE id = m.next_loser_match_id;
  END IF;

  -- Grand final handling + possible reset.
  IF m.bracket_section = 'grand_final' THEN
    v_needs_reset := coalesce(t.grand_final_reset, false)
      AND m.next_winner_match_id IS NOT NULL
      AND p_winner_participant_id = m.away_id;
    IF v_needs_reset THEN
      RETURN jsonb_build_object('ok', true, 'needsReset', true, 'matchId', m.id);
    END IF;
    UPDATE public.tournaments
    SET status = 'completed', winner_participant_id = p_winner_participant_id, updated_at = now()
    WHERE id = t.id;
    RETURN jsonb_build_object('ok', true, 'championId', p_winner_participant_id, 'matchId', m.id);
  END IF;

  IF m.bracket_section = 'grand_final_reset' THEN
    UPDATE public.tournaments
    SET status = 'completed', winner_participant_id = p_winner_participant_id, updated_at = now()
    WHERE id = t.id;
    RETURN jsonb_build_object('ok', true, 'championId', p_winner_participant_id, 'matchId', m.id);
  END IF;

  RETURN jsonb_build_object('ok', true, 'matchId', m.id, 'winnerId', p_winner_participant_id, 'loserId', v_loser_id);
END;
$$;

REVOKE ALL ON FUNCTION public.advance_double_elim_match(uuid, uuid, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.advance_double_elim_match(uuid, uuid, int, int)
  TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

SELECT 'tournaments' AS tbl, count(*) FROM public.tournaments
UNION ALL SELECT 'matches', count(*) FROM public.matches;
