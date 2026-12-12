import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Shuffle, Swords, Trophy } from "lucide-react";
import { toast } from "sonner";
import { supabase, type Tournament, type TournamentParticipant } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { insertDoubleEliminationBracket } from "@/lib/double-elim";
import { captainRiotId, parseRoster } from "@/lib/games/valorant";
import { getGame } from "@/lib/games";
import { handleError } from "@/lib/security";
import { cn } from "@/lib/utils";

type DEMatchRow = {
  id: string;
  bracket_section: string | null;
  round_label: string | null;
  round: number | null;
  position: number | null;
  home_id: string | null;
  away_id: string | null;
  home_score: number | null;
  away_score: number | null;
  played: boolean;
  is_bye: boolean;
  winner_id?: string | null;
};

const SECTION_ORDER = [
  "upper",
  "upper_final",
  "lower",
  "lower_final",
  "grand_final",
  "grand_final_reset",
] as const;

function participantLabel(p: TournamentParticipant | undefined): string {
  if (!p) return "TBD";
  const t = p as unknown as { team_name?: string | null };
  return t.team_name?.trim() || p.club?.trim() || p.player_name || "TBD";
}

function participantSub(p: TournamentParticipant | undefined): string {
  if (!p) return "";
  const riot = captainRiotId(p as unknown as { riot_id?: string | null; roster?: unknown });
  if (riot) return riot;
  return p.club?.trim() && p.club !== (p as unknown as { team_name?: string | null }).team_name
    ? p.club
    : "";
}

export function DoubleElimBracketManager({
  tournament,
  participants,
  readOnly = false,
}: {
  tournament: Tournament;
  participants: TournamentParticipant[];
  readOnly?: boolean;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, { h: string; a: string }>>({});

  const approved = useMemo(() => {
    const ok = participants.filter((p) => p.status === "approved");
    return ok.length >= 4 ? ok : participants;
  }, [participants]);

  const participantById = useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );

  const matchesQuery = useQuery({
    queryKey: ["de_matches", tournament.id],
    queryFn: async (): Promise<DEMatchRow[]> => {
      const { data, error } = await supabase
        .from("matches")
        .select(
          "id, bracket_section, round_label, round, position, home_id, away_id, home_score, away_score, played, is_bye, winner_id",
        )
        .eq("tournament_id", tournament.id)
        .not("bracket_section", "is", null)
        .order("round", { ascending: true })
        .order("position", { ascending: true });
      if (error) {
        // Pre-migration DB (no bracket_section yet): show empty state.
        if (/bracket_section|column|schema cache/i.test(`${error.code ?? ""} ${error.message}`)) return [];
        throw error;
      }
      return (data ?? []) as DEMatchRow[];
    },
  });
  const matches = matchesQuery.data ?? [];

  useEffect(() => {
    if (!matches.length) return;
    setScores((prev) => {
      const next = { ...prev };
      for (const m of matches) {
        if (!next[m.id]) {
          next[m.id] = {
            h: m.home_score != null ? String(m.home_score) : "",
            a: m.away_score != null ? String(m.away_score) : "",
          };
        }
      }
      return next;
    });
  }, [matches]);

  const grandFinalReset = Boolean(
    (tournament.format_config as { grandFinalReset?: boolean } | null)?.grandFinalReset,
  );

  const generate = async (shuffled: boolean) => {
    if (approved.length < 4) {
      toast.error("Need at least 4 approved participants to build a double-elimination bracket");
      return;
    }
    if (matches.length > 0 && matches.some((m) => m.played)) {
      if (!confirm("Regenerating replaces the existing bracket and clears its results. Continue?")) return;
    } else if (matches.length > 0) {
      if (!confirm("Replace the existing bracket with a newly generated one?")) return;
    }
    setBusy(true);
    try {
      const ids = approved.map((p) => p.id);
      const ordered = shuffled
        ? [...ids].sort(() => Math.random() - 0.5)
        : ids;
      if (matches.length) {
        const { error: delErr } = await supabase
          .from("matches")
          .delete()
          .eq("tournament_id", tournament.id)
          .not("bracket_section", "is", null);
        if (delErr) throw delErr;
      }
      await insertDoubleEliminationBracket(tournament.id, tournament.organizer_id ?? "", ordered, {
        grandFinalReset,
      });
      toast.success("Double-elimination bracket generated");
      void qc.invalidateQueries({ queryKey: ["de_matches", tournament.id] });
      void qc.invalidateQueries({ queryKey: ["tournament", tournament.id] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/bracket_section|round_label|next_winner|next_loser|is_bye|column|schema cache/i.test(msg)) {
        toast.error("Bracket database update needed — run supabase-setup/60-valorant-double-elim.sql first.");
      } else {
        toast.error(handleError(e, "DoubleElimBracketManager.generate"));
      }
    } finally {
      setBusy(false);
    }
  };

  const advance = async (m: DEMatchRow, winnerId: string) => {
    const sc = scores[m.id] ?? { h: "", a: "" };
    const h = sc.h.trim() === "" ? null : Number(sc.h);
    const a = sc.a.trim() === "" ? null : Number(sc.a);
    setAdvancingId(m.id);
    try {
      const { error } = await supabase.rpc("advance_double_elim_match", {
        p_match_id: m.id,
        p_winner_participant_id: winnerId,
        p_player1_score: h,
        p_player2_score: a,
      });
      if (error) {
        if (/advance_double_elim_match|PGRST202|Could not find the function/i.test(`${error.code ?? ""} ${error.message}`)) {
          // Pre-migration fallback: save result on this match only.
          const { error: updErr } = await supabase
            .from("matches")
            .update({
              played: true,
              status: "completed",
              home_score: h,
              away_score: a,
            } as never)
            .eq("id", m.id);
          if (updErr) throw updErr;
          toast.message("Result saved. Bracket advancing needs the double-elim SQL update (60-valorant).");
        } else {
          throw error;
        }
      } else {
        toast.success("Winner advanced");
      }
      void qc.invalidateQueries({ queryKey: ["de_matches", tournament.id] });
      void qc.invalidateQueries({ queryKey: ["tournament", tournament.id] });
    } catch (e) {
      toast.error(handleError(e, "DoubleElimBracketManager.advance"));
    } finally {
      setAdvancingId(null);
    }
  };

  const champion = useMemo(() => {
    const finals = matches.filter(
      (m) => m.bracket_section === "grand_final_reset" || m.bracket_section === "grand_final",
    );
    const decided = [...finals].reverse().find((m) => m.played && (m.winner_id || (m.home_score ?? -1) !== (m.away_score ?? -2)));
    if (!decided) return null;
    const winnerId =
      decided.winner_id ??
      (decided.home_score != null && decided.away_score != null
        ? decided.home_score > decided.away_score
          ? decided.home_id
          : decided.away_id
        : null);
    return winnerId ? participantById.get(winnerId) : undefined;
  }, [matches, participantById]);

  const grouped = useMemo(() => {
    const groups = new Map<string, { section: string; label: string; matches: DEMatchRow[] }>();
    for (const m of matches) {
      const key = `${m.bracket_section ?? "upper"}|${m.round_label ?? ""}`;
      const cur = groups.get(key) ?? {
        section: m.bracket_section ?? "upper",
        label: m.round_label ?? "Bracket",
        matches: [],
      };
      cur.matches.push(m);
      groups.set(key, cur);
    }
    return [...groups.values()].sort((a, b) => {
      const ai = (SECTION_ORDER as readonly string[]).indexOf(a.section);
      const bi = (SECTION_ORDER as readonly string[]).indexOf(b.section);
      if (ai !== bi) return ai - bi;
      return (a.matches[0]?.round ?? 0) - (b.matches[0]?.round ?? 0);
    });
  }, [matches]);

  const slot = (m: DEMatchRow, side: "home" | "away") => {
    const pid = side === "home" ? m.home_id : m.away_id;
    const p = pid ? participantById.get(pid) : undefined;
    const score = side === "home" ? m.home_score : m.away_score;
    const isWinner =
      m.played &&
      (m.winner_id ? m.winner_id === pid && pid !== null : score != null && (side === "home" ? (m.home_score ?? -1) > (m.away_score ?? -2) : (m.away_score ?? -1) > (m.home_score ?? -2)));
    return (
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2",
          isWinner ? "bg-emerald-500/15 ring-1 ring-emerald-500/40" : "bg-muted/50",
        )}
      >
        <div className="min-w-0">
          <p className={cn("truncate text-sm font-semibold", !pid && "italic text-muted-foreground")}>
            {p ? participantLabel(p) : "TBD"}
          </p>
          {p && participantSub(p) ? (
            <p className="truncate font-mono text-[10px] text-muted-foreground">{participantSub(p)}</p>
          ) : null}
        </div>
        <span className="flex shrink-0 items-center gap-1.5">
          {m.played && score != null ? (
            <span className="min-w-6 text-center text-sm font-extrabold tabular-nums">{score}</span>
          ) : null}
          {!readOnly && pid && !m.is_bye ? (
            <Button
              type="button"
              size="sm"
              disabled={advancingId === m.id}
              onClick={() => void advance(m, pid)}
              className="min-h-[36px] shrink-0 rounded-lg bg-sky-500 px-2.5 text-[11px] font-bold text-white hover:bg-sky-600 disabled:opacity-50"
            >
              {advancingId === m.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : m.played ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                "Advance"
              )}
            </Button>
          ) : null}
        </span>
      </div>
    );
  };

  const game = getGame(tournament.game);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Trophy className="h-4 w-4 text-amber-500" />
            Double elimination bracket
          </h2>
          <p className="text-[11px] text-muted-foreground">
            {game.name} · Upper + Lower + Grand Final{grandFinalReset ? " (with reset)" : ""} · {approved.length} participants
          </p>
        </div>
        {!readOnly ? (
          <>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void generate(false)}
              className="min-h-[44px] gap-1.5 rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
              {matches.length ? "Regenerate seeded" : "Generate seeded bracket"}
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void generate(true)}
              className="min-h-[44px] gap-1.5 rounded-xl bg-sky-500 font-semibold text-white hover:bg-sky-600 disabled:opacity-50"
            >
              <Shuffle className="h-4 w-4" />
              {matches.length ? "Regenerate shuffled" : "Generate shuffled bracket"}
            </Button>
          </>
        ) : null}
      </div>

      {champion ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-amber-500/20 px-4 py-3 text-center">
          <Trophy className="h-5 w-5 shrink-0 text-amber-500" />
          <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
            Champion — {participantLabel(champion)}
          </p>
        </div>
      ) : null}

      {matchesQuery.isPending ? (
        <div className="grid place-items-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : matches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
          <Swords className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-semibold">No bracket yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {readOnly
              ? "The organizer will generate the bracket here once participants are approved."
              : "Generate a seeded or shuffled double-elimination bracket to start. BYEs auto-advance cleanly for odd fields."}
          </p>
          {!readOnly ? (
            <Button
              type="button"
              disabled={busy || approved.length < 4}
              onClick={() => void generate(false)}
              className="mt-3 min-h-[44px] gap-1.5 rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
              Generate seeded bracket
            </Button>
          ) : null}
          {!readOnly && approved.length < 4 ? (
            <p className="mt-2 text-[11px] text-muted-foreground">Approve at least 4 participants first.</p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => {
            const isFinalish =
              group.section === "upper_final" ||
              group.section === "lower_final" ||
              group.section === "grand_final" ||
              group.section === "grand_final_reset";
            const isGrand = group.section.startsWith("grand_final");
            return (
              <section key={`${group.section}-${group.label}`}>
                <div className="mb-2 flex items-center gap-2">
                  <h3
                    className={cn(
                      "text-xs font-bold uppercase tracking-wider",
                      isGrand
                        ? "text-amber-600 dark:text-amber-400"
                        : isFinalish
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-muted-foreground",
                    )}
                  >
                    {group.label}
                  </h3>
                  {group.section === "upper_final" || group.section === "lower_final" ? (
                    <Badge className="bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/40 dark:text-sky-300">Finals</Badge>
                  ) : null}
                  {isGrand ? (
                    <Badge className="gap-1 bg-amber-500 text-white">
                      <Trophy className="h-3 w-3" /> Grand Final
                    </Badge>
                  ) : null}
                </div>
                <div className="flex gap-3 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {group.matches.map((m) => {
                    const sc = scores[m.id] ?? { h: "", a: "" };
                    return (
                      <div
                        key={m.id}
                        className={cn(
                          "w-[248px] shrink-0 space-y-1.5 rounded-2xl border p-2.5",
                          isGrand
                            ? "border-amber-500/50 bg-amber-500/[0.06] shadow-[0_0_24px_-6px_rgba(245,158,11,0.45)]"
                            : "border-border bg-card",
                        )}
                      >
                        {slot(m, "home")}
                        {slot(m, "away")}
                        {m.is_bye ? (
                          <Badge variant="outline" className="text-[10px]">BYE — auto-advanced</Badge>
                        ) : m.played ? (
                          <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Completed{!readOnly ? " · set winner again to correct" : ""}
                          </p>
                        ) : !readOnly && m.home_id && m.away_id ? (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <Input
                              value={sc.h}
                              onChange={(e) => setScores((prev) => ({ ...prev, [m.id]: { ...sc, h: e.target.value } }))}
                              inputMode="numeric"
                              placeholder="0"
                              aria-label="Player 1 score"
                              className="h-9 w-full min-w-0 text-center text-sm font-bold"
                            />
                            <span className="text-xs font-bold text-muted-foreground">–</span>
                            <Input
                              value={sc.a}
                              onChange={(e) => setScores((prev) => ({ ...prev, [m.id]: { ...sc, a: e.target.value } }))}
                              inputMode="numeric"
                              placeholder="0"
                              aria-label="Player 2 score"
                              className="h-9 w-full min-w-0 text-center text-sm font-bold"
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
