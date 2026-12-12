-- ============================================================================
-- NepARENA — 66 · organizer activated games (multi-game organizers)
--
-- Idempotent. Safe to re-run. Run in Supabase SQL Editor AFTER 62.
-- Organizers choose activated games at apply time (become-organizer form)
-- and can change them later in dashboard branding settings.
-- Pre-migration fallback already works: games are stored comma-joined in
-- the existing primary_game text column and parsed back by the frontend.
-- ============================================================================
BEGIN;

ALTER TABLE public.organizers
  ADD COLUMN IF NOT EXISTS games text[] NOT NULL DEFAULT '{}';

-- Backfill from primary_game ("efootball,valorant" -> {"efootball","valorant"}).
UPDATE public.organizers
SET games = string_to_array(primary_game, ',')
WHERE primary_game IS NOT NULL
  AND primary_game <> ''
  AND (games IS NULL OR cardinality(games) = 0);

COMMENT ON COLUMN public.organizers.games IS
  'Activated game ids for this organizer (efootball, free_fire, pubg, mlbb, ea_fc, valorant, chess).';

COMMIT;
