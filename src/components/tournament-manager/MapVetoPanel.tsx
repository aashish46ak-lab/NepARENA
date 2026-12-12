import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { handleError } from "@/lib/security";

/** Current competitive map pool (Valorant). */
export const VALORANT_MAP_POOL = [
  "Ascent",
  "Bind",
  "Haven",
  "Lotus",
  "Sunset",
  "Abyss",
  "Split",
] as const;

type VetoState = { bans: string[]; picks: string[] };

type Props = {
  matchId: string;
  bestOf?: number;
  meta?: Record<string, unknown> | null;
  onSaved?: () => void;
};

/**
 * Valorant map-veto tracker for one series: bans + picks are toggled per map,
 * the decider is whatever map remains. Persisted to matches.meta.veto
 * (migration 65) — before that migration exists, saving shows a friendly
 * setup message and the panel still works as a visual tracker.
 */
export function MapVetoPanel({ matchId, bestOf = 3, meta, onSaved }: Props) {
  const initial = (meta?.veto ?? {}) as { bans?: string[]; picks?: string[] };
  const [bans, setBans] = useState<string[]>(initial.bans ?? []);
  const [picks, setPicks] = useState<string[]>(initial.picks ?? []);
  const [saving, setSaving] = useState(false);

  const maxPicks = bestOf <= 1 ? 0 : bestOf - 1;
  const maxBans = Math.max(0, VALORANT_MAP_POOL.length - bestOf);
  const remaining = VALORANT_MAP_POOL.filter((m) => !bans.includes(m) && !picks.includes(m));
  const decider = remaining.length === 1 ? remaining[0] : null;

  const toggleBan = (map: string) => {
    if (picks.includes(map)) return;
    if (bans.includes(map)) return setBans(bans.filter((m) => m !== map));
    if (bans.length >= maxBans) return toast.message(`BO${bestOf} allows ${maxBans} bans in this veto`);
    setBans([...bans, map]);
  };

  const togglePick = (map: string) => {
    if (bans.includes(map)) return;
    if (picks.includes(map)) return setPicks(picks.filter((m) => m !== map));
    if (picks.length >= maxPicks) return toast.message(`BO${bestOf} has ${maxPicks} pick(s) — the rest is the decider`);
    setPicks([...picks, map]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const { error } = await supabase
        .from("matches")
        .update({
          meta: {
            ...(meta ?? {}),
            veto: { bans, picks, decider, bestOf, updated_at: new Date().toISOString() },
          },
        } as never)
        .eq("id", matchId);
      if (error) {
        if (/meta|42703|column/i.test(`${error.code ?? ""} ${error.message}`)) {
          toast.error(
            "Map veto saving needs a database update: run supabase-setup/65-match-meta.sql in the Supabase SQL Editor.",
          );
          return;
        }
        throw error;
      }
      toast.success("Map veto saved");
      onSaved?.();
    } catch (e) {
      toast.error(handleError(e, "MapVetoPanel.save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-dashed border-border/60 pt-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Map veto · BO{bestOf}
          {decider ? <span className="ml-2 normal-case text-amber-600 dark:text-amber-400">Decider: {decider}</span> : null}
        </p>
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-[11px]" disabled={saving} onClick={() => void save()}>
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
          Save veto
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {VALORANT_MAP_POOL.map((map) => {
          const banned = bans.includes(map);
          const picked = picks.includes(map);
          const isDecider = decider === map;
          return (
            <div
              key={map}
              className={cn(
                "flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5",
                isDecider
                  ? "border-amber-500/40 bg-amber-500/10"
                  : banned
                    ? "border-rose-500/30 bg-rose-500/10"
                    : picked
                      ? "border-sky-500/40 bg-sky-500/10"
                      : "border-border/60 bg-muted/40",
              )}
            >
              <span className={cn("truncate text-xs font-medium", banned && "line-through opacity-70")}>{map}</span>
              <span className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => toggleBan(map)}
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition",
                    banned ? "bg-rose-500 text-white" : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  Ban
                </button>
                <button
                  type="button"
                  onClick={() => togglePick(map)}
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition",
                    picked ? "bg-sky-500 text-white" : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  Pick
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted-foreground">
        Bans {bans.length}/{maxBans} · Picks {picks.length}/{maxPicks}
        {decider ? " · Decider locked in" : " · Decider appears when one map remains"}
      </p>
    </div>
  );
}
