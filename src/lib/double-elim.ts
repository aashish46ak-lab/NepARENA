/**
 * Double-elimination bracket engine (Upper + Lower + Finals + Grand Final).
 *
 * Pure generation (`generateDoubleEliminationBracket`) supports 4–64
 * participants, pads to the next power of two with BYEs, auto-advances
 * BYE winners cleanly (including into Lower Bracket pairings so nothing
 * gets stuck), and wires every winner/loser pointer.
 * `insertDoubleEliminationBracket` persists specs in a two-step safe
 * write (insert rows, then patch self-referencing links).
 */

export type DoubleElimSection =
  | "upper"
  | "lower"
  | "upper_final"
  | "lower_final"
  | "grand_final"
  | "grand_final_reset";

export interface DoubleElimMatchSpec {
  bracket_section: DoubleElimSection;
  round_label: string;
  round: number;
  position: number;
  home_id: string | null;
  away_id: string | null;
  is_bye: boolean;
  next_winner_index: number | null;
  next_winner_slot: 1 | 2 | null;
  next_loser_index: number | null;
  next_loser_slot: 1 | 2 | null;
}

export interface DoubleElimOptions {
  grandFinalReset?: boolean;
}

type Entrant =
  | { kind: "player"; participantId: string }
  | { kind: "winner"; matchIndex: number }
  | { kind: "loser"; matchIndex: number };

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Standard bracket seed order for a power-of-two field: [1vP, ...] pairings. */
function seedOrder(size: number): number[] {
  if (size === 1) return [1];
  const prev = seedOrder(size / 2);
  const out: number[] = [];
  for (const s of prev) out.push(s, size + 1 - s);
  return out;
}

export function generateDoubleEliminationBracket(
  _tournamentId: string,
  _organizerId: string,
  participantsInput: (string | { id: string })[],
  options: DoubleElimOptions = {},
): DoubleElimMatchSpec[] {
  const ids = participantsInput.map((p) => (typeof p === "string" ? p : p.id)).filter(Boolean);
  const n = ids.length;
  if (n < 4) throw new Error("Double elimination needs at least 4 participants");
  if (n > 64) throw new Error("Double elimination supports at most 64 participants");

  const P = nextPowerOfTwo(n);
  const rounds = Math.log2(P);
  const specs: DoubleElimMatchSpec[] = [];
  let roundSeq = 1;

  const addMatch = (
    section: DoubleElimSection,
    label: string,
    round: number,
    position: number,
    home: Entrant | null,
    away: Entrant | null,
  ): number => {
    const isBye = (home === null) !== (away === null);
    const spec: DoubleElimMatchSpec = {
      bracket_section: section,
      round_label: label,
      round,
      position,
      home_id: home?.kind === "player" ? home.participantId : null,
      away_id: away?.kind === "player" ? away.participantId : null,
      is_bye: isBye,
      next_winner_index: null,
      next_winner_slot: null,
      next_loser_index: null,
      next_loser_slot: null,
    };
    specs.push(spec);
    return specs.length - 1;
  };

  const linkWinner = (fromIndex: number, toIndex: number, slot: 1 | 2) => {
    const s = specs[fromIndex];
    if (!s) return;
    s.next_winner_index = toIndex;
    s.next_winner_slot = slot;
  };
  const linkLoser = (fromIndex: number, toIndex: number, slot: 1 | 2) => {
    const s = specs[fromIndex];
    if (!s) return;
    s.next_loser_index = toIndex;
    s.next_loser_slot = slot;
  };
  /** Wire an entrant source into a match slot. */
  const wire = (entrant: Entrant, matchIndex: number, slot: 1 | 2) => {
    if (entrant.kind === "winner") linkWinner(entrant.matchIndex, matchIndex, slot);
    else if (entrant.kind === "loser") linkLoser(entrant.matchIndex, matchIndex, slot);
  };

  // ── Upper Bracket ─────────────────────────────────────────────────────────
  const order = seedOrder(P);
  let currentSlots: (Entrant | null)[] = order.map((seed) =>
    seed <= n ? ({ kind: "player", participantId: ids[seed - 1]! } as Entrant) : null,
  );
  const ubRounds: number[][] = [];
  for (let r = 1; r <= rounds; r++) {
    const isFinalRound = r === rounds;
    const section: DoubleElimSection = isFinalRound ? "upper_final" : "upper";
    const label = isFinalRound ? "Upper Bracket Final" : `Upper Round ${r}`;
    const thisRound: number[] = [];
    // Resolve a winner-of-bye entrant to its (already known) participant
    // for the slot preset, while keeping the winner link from the bye match.
    const resolveSlot = (e: Entrant | null): Entrant | null => {
      if (e?.kind === "winner" && specs[e.matchIndex]?.is_bye) {
        const sp = specs[e.matchIndex]!;
        const pid = sp.home_id ?? sp.away_id;
        return pid ? ({ kind: "player", participantId: pid } as Entrant) : e;
      }
      return e;
    };
    for (let i = 0; i < currentSlots.length; i += 2) {
      const home = currentSlots[i] ?? null;
      const away = currentSlots[i + 1] ?? null;
      const idx = addMatch(section, label, roundSeq, thisRound.length + 1, resolveSlot(home), resolveSlot(away));
      if (home) wire(home, idx, 1);
      if (away) wire(away, idx, 2);
      thisRound.push(idx);
    }
    ubRounds.push(thisRound);
    roundSeq++;
    // Next round slots: winners of this round (bye winners keep their link).
    currentSlots = thisRound.map(
      (matchIdx) => ({ kind: "winner", matchIndex: matchIdx } as Entrant),
    );
  }
  const ubFinalIndex = ubRounds[rounds - 1]![0]!;

  // ── Lower Bracket ─────────────────────────────────────────────────────────
  // Loser drop groups in order: UR1 losers, UR2 losers, ..., UF loser.
  const loserGroups: Entrant[][] = ubRounds.map((round) =>
    round
      .filter((idx) => !specs[idx]!.is_bye)
      .map((idx) => ({ kind: "loser", matchIndex: idx } as Entrant)),
  );

  let pool: Entrant[] = [];
  let lbRoundNum = 1;
  let lbFinalIndex: number | null = null;

  const playLbRound = (entrants: Entrant[], isFinal: boolean): Entrant[] => {
    const label = isFinal ? "Lower Bracket Final" : `Lower Round ${lbRoundNum}`;
    const roundNumber = roundSeq;
    const winners: Entrant[] = [];
    let position = 1;
    for (let i = 0; i < entrants.length; i += 2) {
      const a = entrants[i]!;
      const b = entrants[i + 1];
      if (!b) {
        // Odd entrant out: auto-advances (bye) into the next round.
        winners.push(a);
        continue;
      }
      const idx = addMatch(isFinal ? "lower_final" : "lower", label, roundNumber, position++, a, b);
      wire(a, idx, 1);
      wire(b, idx, 2);
      winners.push({ kind: "winner", matchIndex: idx });
    }
    if (isFinal) lbFinalIndex = specs.length - 1;
    lbRoundNum++;
    roundSeq++;
    return winners;
  };

  loserGroups.forEach((group, gi) => {
    const isLastGroup = gi === loserGroups.length - 1;
    if (isLastGroup) {
      // UF loser(s): play down to one winner, then the Lower Final.
      pool = [...pool, ...group];
      while (pool.length > 1) {
        pool = playLbRound(pool, pool.length === 2);
      }
      return;
    }
    // Interleave previous LB winners with fresh drop-ins (reversed) so
    // nobody instantly rematches the opponent who just beat them.
    const reversedGroup = [...group].reverse();
    const merged: Entrant[] = [];
    const maxLen = Math.max(pool.length, reversedGroup.length);
    for (let i = 0; i < maxLen; i++) {
      if (pool[i]) merged.push(pool[i]!);
      if (reversedGroup[i]) merged.push(reversedGroup[i]!);
    }
    pool = merged;
    const nextGroupSize = loserGroups[gi + 1]?.length ?? 0;
    while (pool.length > Math.max(1, nextGroupSize)) {
      pool = playLbRound(pool, false);
    }
  });

  // ── Grand Final (+ optional reset) ────────────────────────────────────────
  const gfIndex = addMatch("grand_final", "Grand Final", roundSeq, 1, null, null);
  linkWinner(ubFinalIndex, gfIndex, 1);
  if (lbFinalIndex !== null) linkWinner(lbFinalIndex, gfIndex, 2);
  roundSeq++;

  if (options.grandFinalReset) {
    const resetIndex = addMatch(
      "grand_final_reset",
      "Grand Final Reset",
      roundSeq,
      1,
      null,
      null,
    );
    linkWinner(gfIndex, resetIndex, 1);
    linkLoser(gfIndex, resetIndex, 2);
  }

  return specs;
}

/**
 * Persists a generated bracket: inserts match rows first, then patches
 * self-referencing winner/loser pointers (two-step safe write).
 */
export async function insertDoubleEliminationBracket(
  tournamentId: string,
  organizerId: string,
  participants: (string | { id: string })[],
  options: DoubleElimOptions = {},
): Promise<{ matchIds: string[]; specs: DoubleElimMatchSpec[] }> {
  void organizerId;
  const specs = generateDoubleEliminationBracket(tournamentId, organizerId, participants, options);
  const { supabase } = await import("./supabase");

  // Find-or-create matchdays per round label.
  const labels = [...new Set(specs.map((s) => s.round_label))];
  const { data: existingMd } = await supabase
    .from("matchdays")
    .select("id, name")
    .eq("tournament_id", tournamentId);
  const mdByName = new Map(
    ((existingMd ?? []) as { id: string; name: string }[]).map((r) => [r.name, r.id]),
  );
  const missing = labels.filter((l) => !mdByName.has(l));
  if (missing.length) {
    const baseOrder = (existingMd ?? []).length;
    const { data: created, error: mdErr } = await supabase
      .from("matchdays")
      .insert(
        missing.map((name, i) => ({
          tournament_id: tournamentId,
          name,
          sort_order: baseOrder + i,
          is_published: true,
          notify_enabled: false,
        })),
      )
      .select("id, name");
    if (mdErr) throw mdErr;
    for (const r of (created ?? []) as { id: string; name: string }[]) mdByName.set(r.name, r.id);
  }

  const payload = specs.map((s) => ({
    tournament_id: tournamentId,
    matchday_id: mdByName.get(s.round_label) ?? null,
    bracket_section: s.bracket_section,
    round_label: s.round_label,
    round: s.round,
    position: s.position,
    home_id: s.home_id,
    away_id: s.away_id,
    is_bye: s.is_bye,
    played: s.is_bye,
    status: s.is_bye ? "completed" : "scheduled",
    stage_type: "knockout",
    group_key: null,
    leg: 1,
    series_key: null,
  }));

  const { data: inserted, error } = await supabase.from("matches").insert(payload).select("id");
  if (error) throw error;
  const ids = ((inserted ?? []) as { id: string }[]).map((r) => r.id);
  if (ids.length !== specs.length) throw new Error("Bracket insert returned unexpected row count");

  // Step 2: patch winner/loser pointers.
  const patches = specs
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.next_winner_index !== null || s.next_loser_index !== null);
  for (const { s, i } of patches) {
    const { error: pErr } = await supabase
      .from("matches")
      .update({
        next_winner_match_id: s.next_winner_index !== null ? ids[s.next_winner_index] ?? null : null,
        next_winner_slot: s.next_winner_slot,
        next_loser_match_id: s.next_loser_index !== null ? ids[s.next_loser_index] ?? null : null,
        next_loser_slot: s.next_loser_slot,
      } as never)
      .eq("id", ids[i]!);
    if (pErr) throw pErr;
  }

  return { matchIds: ids, specs };
}

/** Counts matches per section (handy for tests + UI summaries). */
export function countBySection(specs: DoubleElimMatchSpec[]): Record<DoubleElimSection, number> {
  const out: Record<DoubleElimSection, number> = {
    upper: 0,
    lower: 0,
    upper_final: 0,
    lower_final: 0,
    grand_final: 0,
    grand_final_reset: 0,
  };
  for (const s of specs) out[s.bracket_section] += 1;
  return out;
}
