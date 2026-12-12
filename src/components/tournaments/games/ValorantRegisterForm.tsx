import { useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";
import { supabase, type Tournament } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { handleError } from "@/lib/security";
import {
  VALORANT_MODES,
  parseAndValidateRiotId,
  resolveValorantMode,
  validateRosterRiotIds,
} from "@/lib/games/valorant";
import { cn } from "@/lib/utils";

const inputCls =
  "min-h-[44px] rounded-xl border-border bg-muted text-sm text-foreground placeholder:text-muted-foreground focus-visible:ring-sky-500/40";

type RiotPair = { username: string; tag: string };

/**
 * Valorant registration with strict Riot ID validation.
 * 1v1: solo Riot ID. 2v2/5v5: team name + captain + roster Riot IDs,
 * duplicates inside the roster are rejected before submit.
 */
export function ValorantRegisterForm({
  tournament,
  onDone,
}: {
  tournament: Tournament;
  onDone?: () => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const mode = resolveValorantMode({
    game_config: tournament.game_config as Record<string, unknown> | null,
    format_config: tournament.format_config as Record<string, unknown> | null,
  });
  const modeDef = VALORANT_MODES[mode];
  const teamSize = modeDef.teamSize;

  const [teamName, setTeamName] = useState("");
  const [captain, setCaptain] = useState<RiotPair>({ username: "", tag: "" });
  const [mates, setMates] = useState<RiotPair[]>(() =>
    Array.from({ length: Math.max(0, teamSize - 1) }, () => ({ username: "", tag: "" })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const captainPreview = useMemo(
    () => parseAndValidateRiotId(captain.username, captain.tag),
    [captain],
  );

  const setMate = (i: number, patch: Partial<RiotPair>) =>
    setMates((prev) => prev.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));

  const submit = async () => {
    if (!user) {
      toast.message("Sign in to register");
      return;
    }
    setError(null);
    if (teamSize > 1 && !teamName.trim()) {
      setError("Enter your team name");
      return;
    }
    const cap = parseAndValidateRiotId(captain.username, captain.tag);
    if (!cap.ok) {
      setError(`Captain: ${cap.error}`);
      return;
    }
    const formatted = [cap.formatted];
    for (let i = 0; i < mates.length; i++) {
      const mate = mates[i]!;
      const parsed = parseAndValidateRiotId(mate.username, mate.tag);
      if (!parsed.ok) {
        setError(`Player ${i + 2}: ${parsed.error}`);
        return;
      }
      formatted.push(parsed.formatted);
    }
    const rosterCheck = validateRosterRiotIds(formatted, teamSize);
    if (!rosterCheck.ok) {
      setError(rosterCheck.error);
      return;
    }

    setBusy(true);
    try {
      // Duplicate guard: same user OR same captain Riot ID in this tournament.
      let duplicate = false;
      const { data: mine } = await supabase
        .from("tournament_participants")
        .select("id")
        .eq("tournament_id", tournament.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (mine) duplicate = true;
      if (!duplicate) {
        const { data: byRiot, error: riotQueryError } = await supabase
          .from("tournament_participants")
          .select("id")
          .eq("tournament_id", tournament.id)
          .eq("riot_id", cap.formatted)
          .maybeSingle();
        if (!riotQueryError && byRiot) duplicate = true;
      }
      if (duplicate) {
        toast.error("You (or this Riot ID) are already registered for this tournament");
        return;
      }

      const gamePayload = {
        game: "valorant",
        participant_mode: mode,
        team_name: teamName.trim() || null,
        captain: cap.formatted,
        roster: rosterCheck.normalized,
      };
      const legacyRow = {
        tournament_id: tournament.id,
        user_id: user.id,
        player_name: teamName.trim() || cap.formatted,
        team_name: teamName.trim() || null,
        club: teamName.trim() || null,
        status: "pending",
        game_payload: gamePayload,
      };
      let { error: insertError } = await supabase.from("tournament_participants").insert({
        ...legacyRow,
        riot_id: cap.formatted,
        riot_username: cap.username,
        riot_tag: cap.tag,
        roster: rosterCheck.normalized,
      });
      if (insertError && /riot|roster|column/i.test(`${insertError.code ?? ""} ${insertError.message}`)) {
        // Pre-migration database: Riot columns don't exist yet — register
        // with legacy columns (Riot IDs stay inside game_payload).
        const retry = await supabase.from("tournament_participants").insert(legacyRow);
        insertError = retry.error;
      }
      if (insertError) {
        if (insertError.code === "23505" || /duplicate/i.test(insertError.message)) {
          toast.error("You are already registered for this tournament");
        } else {
          toast.error(handleError(insertError, "ValorantRegisterForm.submit"));
        }
        return;
      }
      toast.success("Registration submitted — wait for approval");
      void qc.invalidateQueries({ queryKey: ["tournament", tournament.id] });
      onDone?.();
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <p className="rounded-xl border border-border bg-muted p-4 text-sm text-muted-foreground">
        Sign in to register for this Valorant tournament.
      </p>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-rose-500/25 bg-muted p-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Register · Valorant <span className="text-rose-600 dark:text-rose-400">({modeDef.label})</span>
        </h3>
        <p className="text-xs text-muted-foreground">
          {modeDef.description} Riot ID format: <span className="font-mono font-semibold text-foreground">name#TAG</span>
        </p>
      </div>

      {teamSize > 1 ? (
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground" htmlFor="val-team-name">
            Team name *
          </label>
          <Input
            id="val-team-name"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="e.g. Kathmandu Kings"
            maxLength={48}
            className={inputCls}
          />
        </div>
      ) : null}

      <div className="space-y-1">
        <label className="text-[11px] font-medium text-muted-foreground">
          {teamSize > 1 ? "Captain Riot ID" : "Your Riot ID"} *
        </label>
        <div className="flex gap-1.5">
          <Input
            value={captain.username}
            onChange={(e) => setCaptain((p) => ({ ...p, username: e.target.value }))}
            placeholder="emperor"
            maxLength={24}
            className={cn(inputCls, "min-w-0 flex-1")}
            aria-label="In-game username"
          />
          <Input
            value={captain.tag}
            onChange={(e) => setCaptain((p) => ({ ...p, tag: e.target.value }))}
            placeholder="#SHIN"
            maxLength={8}
            className={cn(inputCls, "w-24 shrink-0")}
            aria-label="Riot tag code"
          />
        </div>
        <p className={cn("text-[11px]", captainPreview.ok ? "font-semibold text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
          {captainPreview.ok ? captainPreview.formatted : "e.g. emperor#SHIN"}
        </p>
      </div>

      {mates.map((mate, i) => (
        <div key={i} className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            Player {i + 2} Riot ID *
          </label>
          <div className="flex gap-1.5">
            <Input
              value={mate.username}
              onChange={(e) => setMate(i, { username: e.target.value })}
              placeholder={`player${i + 2}`}
              maxLength={24}
              className={cn(inputCls, "min-w-0 flex-1")}
              aria-label={`Player ${i + 2} username`}
            />
            <Input
              value={mate.tag}
              onChange={(e) => setMate(i, { tag: e.target.value })}
              placeholder="#TAG"
              maxLength={8}
              className={cn(inputCls, "w-24 shrink-0")}
              aria-label={`Player ${i + 2} tag`}
            />
          </div>
        </div>
      ))}

      {error ? (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}

      <Button
        type="button"
        className="min-h-[44px] w-full bg-gradient-to-r from-sky-500 to-violet-600 font-semibold text-white hover:opacity-90 disabled:opacity-50"
        disabled={busy}
        onClick={() => void submit()}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit registration"}
      </Button>
    </div>
  );
}
