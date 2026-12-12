import { useEffect, useMemo, useRef, useState } from "react";
import {
  supabase,
  type Match,
  type Tournament,
  type TournamentParticipant,
} from "@/lib/supabase";
import {
  generateFixturesForTournament,
  bracketLabel,
  pairSwissRound,
} from "@/lib/brackets";
import { getGame } from "@/lib/games";
import { MapVetoPanel } from "./MapVetoPanel";
import { parseFormatConfig, hasGroupStage } from "@/lib/tournament-format";
import { seedKnockoutFromGroups, advanceKnockoutWinners } from "@/lib/seed-knockout";
import { logActivity } from "@/lib/activity";
import { SubmissionsReview } from "./ResultsTab";
import { KnockoutSetupPanel } from "./KnockoutSetupPanel";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  Save,
  Shuffle,
  Trash2,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import {
  matchdayName,
  normalizeMatchdayLabel,
  migrateLegacyMatchdayNames,
  recomputeStandings,
  type TournamentData,
} from "./shared";
import { cn } from "@/lib/utils";
import { handleError } from "@/lib/security";

interface Props {
  tournament: Tournament;
  data: TournamentData;
}

function getPlayer(
  data: TournamentData,
  id: string | null,
): TournamentParticipant | undefined {
  if (!id) return undefined;
  return data.players.find((p) => p.id === id);
}

function sideLabel(p: TournamentParticipant | undefined): string {
  if (!p) return "TBD";
  return p.club?.trim() || p.player_name;
}

function sidePhoto(
  data: TournamentData,
  p: TournamentParticipant | undefined,
): string | null {
  if (!p) return null;
  if (p.photo_url) return p.photo_url;
  if (p.user_id) return data.profiles.get(p.user_id)?.avatar_url ?? null;
  return null;
}

async function publishAndNotify(
  tournament: Tournament,
  matchdayId: string,
  matchdayLabel: string,
  published: boolean,
  matches: Match[],
) {
  const { error } = await supabase
    .from("matchdays")
    .update({ is_published: published, notify_enabled: published })
    .eq("id", matchdayId);
  if (error) throw error;
  if (!published) return 0;
  const mdMatches = matches.filter((m) => m.matchday_id === matchdayId && !m.played);
  const partIds = [
    ...new Set(
      mdMatches.flatMap((m) => [m.home_id, m.away_id].filter(Boolean) as string[]),
    ),
  ];
  if (partIds.length === 0) return 0;
  const { data: parts } = await supabase
    .from("tournament_participants")
    .select("id, user_id")
    .in("id", partIds)
    .eq("status", "approved");
  const userIds = [
    ...new Set(
      ((parts ?? []) as { user_id: string | null }[])
        .map((p) => p.user_id)
        .filter(Boolean) as string[],
    ),
  ];
  if (userIds.length === 0) return 0;
  const rows = userIds.map((user_id) => ({
    user_id,
    title: "Fixtures published",
    body: tournament.name + " — " + matchdayLabel + " is live. Check pending matches on your home page.",
    type: "match",
    link: "/#pending-matches",
  }));
  const { error: nErr } = await supabase.from("notifications").insert(rows);
  if (nErr) throw nErr;
  return rows.length;
}

export function FixturesTab({ tournament, data }: Props) {
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [setupKoOpen, setSetupKoOpen] = useState(false);
  const approved = data.players.filter((p) => p.status === "approved");
  const fmtCfg = useMemo(
    () => parseFormatConfig(tournament.format_config, tournament.bracket_type),
    [tournament.format_config, tournament.bracket_type],
  );
  const canStartKnockout = hasGroupStage(fmtCfg);
  const knockoutStarted = !!fmtCfg.knockoutStarted;
  const gameDef = getGame(tournament.game ?? fmtCfg.gameId);
  const isSwiss = fmtCfg.preset === "swiss" || gameDef.id === "chess";
  const isValorant = gameDef.id === "valorant";
  const valorantBestOf =
    fmtCfg.stages.find((s) => s.knockout)?.knockout?.bestOf ?? 3;
  const nextSwissRound =
    data.matches.reduce((mx, m) => Math.max(mx, m.round ?? 0), 0) + 1;
  const hasDoubleElim = data.matches.some(
    (m) => (m as unknown as { bracket_section?: string | null }).bracket_section,
  );

  const setKnockoutStarted = async (on: boolean) => {
    setBusy(true);
    try {
      const next = { ...fmtCfg, knockoutStarted: on };
      const { error } = await supabase
        .from("tournaments")
        .update({ format_config: next })
        .eq("id", tournament.id);
      if (error) throw error;
      toast.success(on ? "Knockout started — bracket is now public" : "Knockout hidden from public");
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.setKnockoutStarted"));
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    type G = { id: string | null; name: string; matches: Match[]; sort: number };
    const map = new Map<string, G>();
    for (const m of data.matches) {
      const name = matchdayName(data.matchdays, m);
      const md = data.matchdays.find((d) => d.id === m.matchday_id);
      const existing = map.get(name);
      if (existing) {
        existing.matches.push(m);
        existing.sort = Math.min(existing.sort, md?.sort_order ?? 999);
      } else {
        map.set(name, {
          id: md?.id ?? m.matchday_id,
          name,
          matches: [m],
          sort: md?.sort_order ?? 999,
        });
      }
    }
    for (const md of data.matchdays) {
      const name = normalizeMatchdayLabel(md.name);
      if (!map.has(name)) {
        map.set(name, { id: md.id, name, matches: [], sort: md.sort_order ?? 999 });
      }
    }
    const stageOrder = (name: string): number => {
      const n = name.toLowerCase();
      const md = n.match(/matchday\s+(\d+)/);
      if (md) return Number(md[1]);
      if (n.includes("round of 32")) return 100;
      if (n.includes("round of 16")) return 110;
      if (n.includes("round of 8") || n.includes("quarter")) return 120;
      if (n.includes("semi")) return 130;
      if (n.includes("final") && !n.includes("third")) return 140;
      if (n.includes("third")) return 150;
      return 200 + (map.get(name)?.sort ?? 999);
    };
    return [...map.values()].sort((a, b) => stageOrder(a.name) - stageOrder(b.name) || a.sort - b.sort);
  }, [data.matches, data.matchdays]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const changed = await migrateLegacyMatchdayNames(tournament.id, data.matchdays, data.matches);
      if (changed && !cancelled) data.reload();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournament.id, data.matchdays.length]);

  const [selected, setSelected] = useState<string | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const activeName =
    selected && groups.some((g) => g.name === selected) ? selected : (groups[0]?.name ?? null);
  const activeGroup = groups.find((g) => g.name === activeName);
  const activeMatches = activeGroup?.matches ?? [];
  const activeMatchesByGroup = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of activeMatches) {
      const raw = (m as { group_key?: string | null }).group_key?.trim() || "";
      const key = !raw
        ? ""
        : raw.length === 1
          ? `Group ${raw}`
          : raw.startsWith("Group")
            ? raw
            : `Group ${raw}`;
      const list = map.get(key) ?? [];
      list.push(m);
      map.set(key, list);
    }
    return [...map.entries()].sort((a, b) => {
      if (a[0] === "") return 1;
      if (b[0] === "") return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [activeMatches]);
  const activeMdId = activeGroup?.id ?? null;
  const activeMd = data.matchdays.find((d) => d.id === activeMdId);
  const isPublished = !!activeMd?.is_published;
  const activeIdx = groups.findIndex((g) => g.name === activeName);

  const selectMatchday = (name: string) => {
    setSelected(name);
    tabRefs.current
      .get(name)
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };
  const prevMatchday = () => {
    if (activeIdx > 0) selectMatchday(groups[activeIdx - 1]!.name);
  };
  const nextMatchday = () => {
    if (activeIdx < groups.length - 1) selectMatchday(groups[activeIdx + 1]!.name);
  };

  const generate = async () => {
    if (approved.length < 2) return toast.error("Need at least 2 approved players");
    if (
      data.matches.length > 0 &&
      !confirm("Regenerating clears all existing fixtures and results. Continue?")
    )
      return;
    setBusy(true);
    try {
      await supabase.from("matches").delete().eq("tournament_id", tournament.id);
      await supabase.from("matchdays").delete().eq("tournament_id", tournament.id);
      const specs = generateFixturesForTournament(
        tournament,
        approved.map((p) => p.id),
      );
      for (const s of specs) s.matchday = normalizeMatchdayLabel(s.matchday);
      const names = [...new Set(specs.map((s) => s.matchday))];
      const { data: mdRows, error: mdErr } = await supabase
        .from("matchdays")
        .insert(
          names.map((name, i) => ({
            tournament_id: tournament.id,
            name,
            sort_order: i,
            is_published: false,
            notify_enabled: false,
          })),
        )
        .select();
      if (mdErr) throw mdErr;
      const mdId = new Map(
        (mdRows ?? []).map((r: { id: string; name: string }) => [r.name, r.id]),
      );
      const payload = specs.map((s, i) => ({
        tournament_id: tournament.id,
        matchday_id: mdId.get(s.matchday) ?? null,
        round: s.round,
        position: s.position ?? i + 1,
        home_id: s.home_id,
        away_id: s.away_id,
        played: false,
        status: "scheduled",
        stage_id: s.stage_id ?? null,
        stage_type: s.stage_type ?? null,
        group_key: s.group_key ?? null,
        leg: s.leg ?? 1,
        series_key: s.series_key ?? null,
      }));
      const { error } = await supabase.from("matches").insert(payload);
      if (error) throw error;
      toast.success(payload.length + " fixtures generated");
      void logActivity("fixtures.generate", {
        tournament: tournament.name,
        matches: payload.length,
      });
      setSelected(null);
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.generate"));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Chess/Swiss: generate the NEXT round pairings from current standings.
   * Players are sorted by points (then wins), paired greedily avoiding
   * rematches; odd field gives the lowest-ranked player a bye (auto-win).
   */
  const generateNextSwissRound = async () => {
    if (approved.length < 2) return toast.error("Need at least 2 approved players");
    setBusy(true);
    try {
      const pts = fmtCfg.points;
      const scores = new Map<string, { points: number; wins: number }>();
      const playedPairs = new Set<string>();
      const bump = (id: string, addPoints: number, addWin: boolean) => {
        const cur = scores.get(id) ?? { points: 0, wins: 0 };
        cur.points += addPoints;
        if (addWin) cur.wins += 1;
        scores.set(id, cur);
      };
      for (const m of data.matches) {
        if (m.home_id && m.away_id) {
          playedPairs.add([m.home_id, m.away_id].sort().join("|"));
        }
        if (!m.played || m.home_score == null || m.away_score == null) continue;
        if (m.home_id && m.away_id) {
          if (m.home_score > m.away_score) {
            bump(m.home_id, pts.win, true);
            bump(m.away_id, pts.loss, false);
          } else if (m.home_score < m.away_score) {
            bump(m.away_id, pts.win, true);
            bump(m.home_id, pts.loss, false);
          } else {
            bump(m.home_id, pts.draw, false);
            bump(m.away_id, pts.draw, false);
          }
        } else if (m.home_id && !m.away_id) {
          bump(m.home_id, pts.win, true);
        }
      }
      const sortedIds = [...approved]
        .sort((a, b) => {
          const sa = scores.get(a.id) ?? { points: 0, wins: 0 };
          const sb = scores.get(b.id) ?? { points: 0, wins: 0 };
          if (sb.points !== sa.points) return sb.points - sa.points;
          if (sb.wins !== sa.wins) return sb.wins - sa.wins;
          return sideLabel(a).localeCompare(sideLabel(b));
        })
        .map((p) => p.id);

      const specs = pairSwissRound(sortedIds, nextSwissRound, playedPairs);
      for (const s of specs) s.matchday = normalizeMatchdayLabel(s.matchday);
      const mdName = specs[0]?.matchday;
      if (!mdName) throw new Error("Could not build Swiss pairings");

      let mdId = data.matchdays.find((d) => d.name === mdName)?.id;
      if (!mdId) {
        const { data: mdRow, error: mdErr } = await supabase
          .from("matchdays")
          .insert({
            tournament_id: tournament.id,
            name: mdName,
            sort_order: data.matchdays.length,
            is_published: false,
            notify_enabled: false,
          })
          .select("id")
          .single();
        if (mdErr) throw mdErr;
        mdId = (mdRow as { id: string }).id;
      }

      const payload = specs.map((s, i) => {
        const isBye = !s.away_id;
        return {
          tournament_id: tournament.id,
          matchday_id: mdId ?? null,
          round: s.round,
          position: s.position ?? i + 1,
          home_id: s.home_id,
          away_id: s.away_id,
          played: isBye,
          status: isBye ? "completed" : "scheduled",
          home_score: isBye ? pts.win : null,
          away_score: isBye ? pts.loss : null,
          stage_id: s.stage_id ?? null,
          stage_type: s.stage_type ?? "league",
          group_key: null,
          leg: 1,
          series_key: null,
        };
      });
      const { error } = await supabase.from("matches").insert(payload);
      if (error) throw error;
      toast.success(`Swiss Round ${nextSwissRound} generated (${payload.length} pairings)`);
      void logActivity("fixtures.swiss.next", {
        tournament: tournament.name,
        round: nextSwissRound,
        matches: payload.length,
      });
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.generateNextSwissRound"));
    } finally {
      setBusy(false);
    }
  };

  const removeMatch = async (m: Match) => {
    const { error } = await supabase.from("matches").delete().eq("id", m.id);
    if (error) return toast.error(handleError(error, "FixturesTab.removeMatch"));
    data.reload();
  };

  const addMatch = async () => {
    const maxRound = Math.max(0, ...data.matches.map((m) => m.round ?? 0));
    const { error } = await supabase.from("matches").insert({
      tournament_id: tournament.id,
      matchday_id: activeMdId,
      round: maxRound || 1,
      position:
        data.matches.filter((m) => m.round === (maxRound || 1)).length + 1,
      home_id: null,
      away_id: null,
      played: false,
      status: "scheduled",
    });
    if (error) return toast.error(handleError(error, "FixturesTab.addMatch"));
    data.reload();
  };

  const onPublishToggle = async (on: boolean) => {
    if (!activeMdId || !activeName) {
      toast.error("Select a matchday first");
      return;
    }
    setToggling(true);
    try {
      const n = await publishAndNotify(
        tournament,
        activeMdId,
        activeName,
        on,
        data.matches,
      );
      toast.success(
        on
          ? activeName + " published" + (n ? " (" + n + ")" : "")
          : activeName + " unpublished",
      );
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.onPublishToggle"));
    } finally {
      setToggling(false);
    }
  };

  const [draftScores, setDraftScores] = useState<
    Record<string, { hs: string; as: string }>
  >({});
  const [savingMd, setSavingMd] = useState(false);
  const [savingOne, setSavingOne] = useState<string | null>(null);
  const [dlBusy, setDlBusy] = useState(false);
  const matchdayCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const next: Record<string, { hs: string; as: string }> = {};
    for (const m of activeMatches) {
      next[m.id] = {
        hs: m.home_score != null ? String(m.home_score) : "",
        as: m.away_score != null ? String(m.away_score) : "",
      };
    }
    setDraftScores(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeName,
    activeMatches.map((m) => `${m.id}:${m.home_score}:${m.away_score}`).join("|"),
  ]);

  const setDraft = (id: string, side: "hs" | "as", value: string) => {
    const clean = value.replace(/[^0-9]/g, "").slice(0, 3);
    setDraftScores((prev) => ({
      ...prev,
      [id]: {
        hs: side === "hs" ? clean : (prev[id]?.hs ?? ""),
        as: side === "as" ? clean : (prev[id]?.as ?? ""),
      },
    }));
  };

  const saveMatchday = async () => {
    if (!activeMatches.length) return toast.error("No matches in this matchday");
    setSavingMd(true);
    try {
      let n = 0;
      for (const m of activeMatches) {
        if (!m.home_id || !m.away_id) continue;
        const d = draftScores[m.id] ?? { hs: "", as: "" };
        const hs = d.hs.trim();
        const ascore = d.as.trim();
        if (hs === "" && ascore === "" && !m.played) continue;
        const played = hs !== "" && ascore !== "";
        const homeNum = hs === "" ? null : Number(hs);
        const awayNum = ascore === "" ? null : Number(ascore);
        if (played && (!Number.isFinite(homeNum!) || !Number.isFinite(awayNum!))) {
          continue;
        }
        const { error } = await supabase
          .from("matches")
          .update({
            home_score: homeNum,
            away_score: awayNum,
            status: played ? "finished" : "scheduled",
            played,
          })
          .eq("id", m.id);
        if (error) throw error;
        n++;
      }
      await recomputeStandings(tournament.id);
      toast.success(
        n
          ? `${activeName} saved · ${n} match(es) · standings updated`
          : "Nothing to save",
      );
      void logActivity("result.save_matchday", {
        tournament: tournament.name,
        matchday: activeName,
        count: n,
      });
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.saveMatchday"));
    } finally {
      setSavingMd(false);
    }
  };

  const saveOneMatch = async (m: Match) => {
    if ((m as unknown as { bracket_section?: string | null }).bracket_section) {
      toast.message("Use the Bracket tab to advance double-elimination matches — winners move automatically there.");
      return;
    }
    if (!m.home_id || !m.away_id) return toast.error("Both sides required");
    const d = draftScores[m.id] ?? { hs: "", as: "" };
    const hs = d.hs.trim();
    const ascore = d.as.trim();
    if (hs === "" || ascore === "") return toast.error("Enter both scores");
    const homeNum = Number(hs);
    const awayNum = Number(ascore);
    if (!Number.isFinite(homeNum) || !Number.isFinite(awayNum)) {
      return toast.error("Invalid scores");
    }
    setSavingOne(m.id);
    try {
      const { error } = await supabase
        .from("matches")
        .update({
          home_score: homeNum,
          away_score: awayNum,
          status: "finished",
          played: true,
        })
        .eq("id", m.id);
      if (error) throw error;
      await recomputeStandings(tournament.id);
      toast.success("Result saved — standings updated");
      void logActivity("result.save", {
        tournament: tournament.name,
        match: m.id,
      });
      data.reload();
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.saveOneMatch"));
    } finally {
      setSavingOne(null);
    }
  };

  const downloadMatchdayPng = async () => {
    const el = matchdayCardRef.current;
    if (!el) return toast.error("Nothing to download");
    setDlBusy(true);
    try {
      const mod = await import("html2canvas").catch(() => null);
      if (!mod?.default) {
        toast.error("Download not available");
        return;
      }
      const canvas = await mod.default(el, {
        backgroundColor: "#070b14",
        scale: 2,
        useCORS: true,
        logging: false,
      });
      const a = document.createElement("a");
      const slug = (activeName || "matchday")
        .replace(/[^a-z0-9]+/gi, "-")
        .toLowerCase();
      a.download = `${(tournament.name || "tournament")
        .replace(/[^a-z0-9]+/gi, "-")
        .toLowerCase()}-${slug}-fixtures.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
      toast.success("Fixture PNG downloaded");
    } catch (e) {
      toast.error(handleError(e, "FixturesTab.downloadMatchdayPng"));
    } finally {
      setDlBusy(false);
    }
  };

  const renderMatchRow = (m: Match) => {
    const homeP = getPlayer(data, m.home_id);
    const awayP = getPlayer(data, m.away_id);
    const homeLabel = sideLabel(homeP);
    const awayLabel = sideLabel(awayP);
    const homePhoto = sidePhoto(data, homeP);
    const awayPhoto = sidePhoto(data, awayP);
    const draft = draftScores[m.id] ?? { hs: "", as: "" };
    const disabled = !m.home_id || !m.away_id;
    return (
      <div
        key={m.id}
        className="space-y-2 rounded-xl border border-border/60 px-3 py-2.5"
      >
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
            <span className="max-w-[100px] truncate text-right text-xs font-semibold">
              {homeLabel}
            </span>
            <Avatar className="h-7 w-7 shrink-0">
              <AvatarImage src={homePhoto ?? undefined} />
              <AvatarFallback className="bg-secondary text-[9px]">
                {homeLabel.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Input
              className="h-8 w-11 px-0 text-center text-sm font-bold"
              inputMode="numeric"
              maxLength={3}
              placeholder="–"
              value={draft.hs}
              disabled={disabled || savingMd}
              onChange={(e) => setDraft(m.id, "hs", e.target.value)}
            />
            <span className="text-xs font-bold text-muted-foreground">-</span>
            <Input
              className="h-8 w-11 px-0 text-center text-sm font-bold"
              inputMode="numeric"
              maxLength={3}
              placeholder="–"
              value={draft.as}
              disabled={disabled || savingMd}
              onChange={(e) => setDraft(m.id, "as", e.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <Avatar className="h-7 w-7 shrink-0">
              <AvatarImage src={awayPhoto ?? undefined} />
              <AvatarFallback className="bg-secondary text-[9px]">
                {awayLabel.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="max-w-[100px] truncate text-xs font-semibold">
              {awayLabel}
            </span>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 shrink-0 text-muted-foreground"
            onClick={() => void removeMatch(m)}
            title="Remove match"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="flex items-center justify-between border-t border-border/30 pt-1.5">
          <div>
            {m.played ? (
              <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Played</span>
            ) : disabled ? (
              <span className="text-[10px] text-muted-foreground">TBD sides</span>
            ) : (
              <span className="text-[10px] text-muted-foreground">Scheduled</span>
            )}
          </div>
          <Button
            size="sm"
            className="h-7 gap-1 btn-primary-high-contrast px-3 text-xs font-medium"
            disabled={disabled || savingOne === m.id || savingMd}
            onClick={() => void saveOneMatch(m)}
          >
            {savingOne === m.id ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Save className="h-3 w-3" />
            )}
            Save
          </Button>
        </div>
        {isValorant && !disabled ? (
          <MapVetoPanel
            matchId={m.id}
            bestOf={valorantBestOf}
            meta={(m as unknown as { meta?: Record<string, unknown> | null }).meta ?? null}
            onSaved={() => data.reload()}
          />
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-4 pt-4">
      {hasDoubleElim ? (
        <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
          Double-elimination bracket detected — generate and advance winners from the{" "}
          <strong>Bracket tab</strong> so winners/losers move automatically.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={generate}
          disabled={busy}
          className="btn-primary-high-contrast"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Shuffle className="h-4 w-4 mr-1.5" />
          )}
          {data.matches.length ? "Regenerate fixtures" : "Generate fixtures"}
        </Button>
        {isSwiss && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => void generateNextSwissRound()}
            disabled={busy || approved.length < 2}
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Generate Swiss Round {nextSwissRound}
          </Button>
        )}
        {canStartKnockout && (
          <Button
            type="button"
            variant={knockoutStarted ? "outline" : "default"}
            className={!knockoutStarted ? "btn-primary-high-contrast" : ""}
            disabled={busy || data.matches.length === 0}
            onClick={() => setSetupKoOpen(true)}
          >
            <Trophy className="mr-1.5 h-4 w-4" />
            {knockoutStarted ? "Edit playoff seeds" : "Start playoffs"}
          </Button>
        )}
        {canStartKnockout && knockoutStarted && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border/60 px-3 py-2 text-xs font-semibold">
            <Switch
              checked={knockoutStarted}
              disabled={busy}
              onCheckedChange={(on) => {
                if (!on) void setKnockoutStarted(false);
              }}
            />
            <span className="text-emerald-600 dark:text-emerald-300">Knockout live</span>
          </label>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={busy || data.matches.length === 0}
          onClick={() => {
            setBusy(true);
            void advanceKnockoutWinners(tournament, data)
              .catch((e) =>
                toast.error(handleError(e, "FixturesTab.advanceKnockoutWinners")),
              )
              .finally(() => setBusy(false));
          }}
        >
          Advance KO winners
        </Button>
        <Button variant="secondary" onClick={addMatch} disabled={!activeMdId}>
          <Plus className="h-4 w-4 mr-1.5" /> Add match
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          Format: {bracketLabel(tournament.bracket_type)} · {approved.length}{" "}
          players · {groups.length} matchdays
        </span>
      </div>

      {data.matches.length === 0 && groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center text-sm text-muted-foreground">
          No fixtures yet. Click <strong>Generate fixtures</strong>.
        </div>
      ) : (
        <>
          <div className="mx-auto flex max-w-[420px] items-center gap-1.5">
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0"
              disabled={activeIdx <= 0}
              onClick={prevMatchday}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex flex-1 gap-2 overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-1">
              {groups.map((g) => {
                const played = g.matches.filter((m) => m.played).length;
                const isActive = g.name === activeName;
                const pub = !!data.matchdays.find((d) => d.id === g.id)?.is_published;
                return (
                  <button
                    key={g.name}
                    ref={(el) => {
                      if (el) tabRefs.current.set(g.name, el);
                      else tabRefs.current.delete(g.name);
                    }}
                    type="button"
                    onClick={() => selectMatchday(g.name)}
                    className={cn(
                      "flex min-w-[100px] shrink-0 snap-center flex-col items-center rounded-xl border px-3 py-2 text-center transition",
                      isActive
                        ? "border-brand bg-brand/15"
                        : "border-border/60 bg-secondary/30 hover:bg-secondary/50",
                    )}
                  >
                    <div
                      className={cn(
                        "w-full truncate text-xs font-semibold",
                        isActive && "text-brand-glow",
                      )}
                    >
                      {g.name}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      {played}/{g.matches.length}
                      {pub ? " · Live" : " · Draft"}
                    </div>
                  </button>
                );
              })}
            </div>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0"
              disabled={activeIdx >= groups.length - 1}
              onClick={nextMatchday}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {activeName && (
            <div
              ref={matchdayCardRef}
              className="glass mx-auto w-full max-w-[420px] space-y-3 rounded-2xl p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2">
                <h3 className="truncate text-sm font-semibold">{activeName}</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    className="h-8 gap-1 btn-primary-high-contrast px-3 text-xs font-semibold"
                    disabled={savingMd || activeMatches.length === 0}
                    onClick={() => void saveMatchday()}
                  >
                    {savingMd ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save matchday
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 px-3 text-xs font-semibold"
                    disabled={dlBusy || activeMatches.length === 0}
                    onClick={() => void downloadMatchdayPng()}
                  >
                    {dlBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    Download PNG
                  </Button>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                    <Switch
                      checked={isPublished}
                      disabled={toggling || !activeMdId}
                      onCheckedChange={(on) => void onPublishToggle(on)}
                    />
                    {isPublished ? "Published" : "Publish"}
                  </label>
                </div>
              </div>
              <div className="space-y-2">
                {activeMatches.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    No matches in this matchday.
                  </p>
                ) : (
                  activeMatchesByGroup.flatMap(([gKey, gMatches]) => [
                    ...(gKey
                      ? [
                          <div
                            key={`g-${gKey}`}
                            className="flex items-center gap-2 pt-2 first:pt-0"
                          >
                            <span className="h-px flex-1 bg-border/50" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-glow">
                              {gKey}
                            </span>
                            <span className="h-px flex-1 bg-border/50" />
                          </div>,
                        ]
                      : []),
                    ...gMatches.map((m) => renderMatchRow(m)),
                  ])
                )}
              </div>
              <div className="flex flex-col items-center gap-0.5 border-t border-border/40 pt-2">
                <span className="text-[9px] font-extrabold tracking-[0.18em] text-muted-foreground/70">
                  NEPARENA
                </span>
                <span className="text-[7px] text-muted-foreground/50">
                  Powered by NepARENA
                </span>
              </div>
            </div>
          )}
        </>
      )}

      <div className="mt-6 space-y-2 border-t border-border/50 pt-4">
        <SubmissionsReview tournament={tournament} data={data} />
      </div>

      <KnockoutSetupPanel
        tournament={tournament}
        data={data}
        open={setupKoOpen}
        onClose={() => setSetupKoOpen(false)}
      />
    </div>
  );
}
