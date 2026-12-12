import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ImageUpload } from "@/components/ImageUpload";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { ImageIcon, Loader2, Palette } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { saveOrganizerTheme } from "@/lib/save-organizer-theme";
import { listGames, parseGameKeys, type GameId } from "@/lib/games";
import { notifyPlatformAdmins } from "@/lib/organizers";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

type BrandingRow = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  theme_id: string | null;
  primary_game?: string | null;
  games?: string[] | null;
};

const THEMES = [
  { id: "black-silver", label: "Black / Silver" },
  { id: "midnight-blue", label: "Midnight Blue" },
  { id: "emerald", label: "Emerald" },
  { id: "crimson", label: "Crimson" },
  { id: "violet", label: "Violet" },
];

export function SiteSettingsPanel({
  organizerId,
  organizerSlug,
}: {
  organizerId: string | null;
  organizerSlug: string | null;
}) {
  const [row, setRow] = useState<BrandingRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();
  const { user } = useAuth();
  const [requestGames, setRequestGames] = useState<GameId[]>([]);
  const [reqBusy, setReqBusy] = useState(false);

  useEffect(() => {
    if (!organizerId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("organizers")
        .select("id, slug, name, tagline, description, logo_url, banner_url, primary_color, secondary_color, theme_id, primary_game")
        .eq("id", organizerId)
        .maybeSingle();
      if (cancelled) return;
      if (error) toast.error(error.message);
      setRow((data as BrandingRow | null) ?? null);
      if (data && !error) {
        const g = await supabase.from("organizers").select("games").eq("id", organizerId).maybeSingle();
        if (!cancelled && !g.error) {
          const games = (g.data as { games?: string[] | null } | null)?.games ?? null;
          if (games) setRow((prev) => (prev ? { ...prev, games } : prev));
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [organizerId]);

  if (!organizerId) {
    return <p className="text-sm text-muted-foreground">Select an organizer to edit its branding.</p>;
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (!row) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        This organizer record could not be loaded. Check that your account is an owner/admin and that
        <code className="mx-1 rounded bg-muted px-1">supabase-setup/60-organizer-isolation-forms-hardening.sql</code>
        has been applied.
      </div>
    );
  }

  const patch = (p: Partial<BrandingRow>) => setRow((prev) => (prev ? { ...prev, ...p } : prev));

  const selectedGames = parseGameKeys(row.games ?? row.primary_game);
  const unactivatedGames = listGames().filter((g) => !selectedGames.includes(g.id));

  const toggleGame = (id: GameId) => {
    const next = selectedGames.includes(id)
      ? selectedGames.filter((g) => g !== id)
      : [...selectedGames, id];
    if (!next.length) return toast.error("Select at least one game");
    patch({ games: next });
  };

  const sendGameRequest = async () => {
    if (!user || !row || !requestGames.length || reqBusy) return;
    setReqBusy(true);
    try {
      const { error } = await supabase.from("organizer_requests").insert({
        user_id: user.id,
        org_name: row.name,
        contact_email: user.email ?? "",
        description: `Existing organizer (${row.slug}) requests activation for: ${requestGames.join(", ")}`,
        social_links: {
          games: requestGames,
          game: requestGames[0],
          existingOrganizerId: row.id,
          type: "game-expansion",
        },
        status: "pending",
      });
      if (error) throw error;
      try {
        await notifyPlatformAdmins({
          title: "Game activation request",
          body: `${row.name} wants to activate: ${requestGames.join(", ")}`,
          link: "/platform",
          actorId: user.id,
        });
      } catch {
        /* non-blocking */
      }
      toast.success("Activation request sent — platform admin will review it.");
      setRequestGames([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send request");
    } finally {
      setReqBusy(false);
    }
  };

  const save = async () => {
    if (!row) return;
    const slug = organizerSlug || row.slug;
    if (!slug) {
      toast.error("Organizer slug missing — cannot save safely.");
      return;
    }
    setSaving(true);
    try {
      await saveOrganizerTheme({
        slug,
        name: row.name,
        tagline: row.tagline,
        description: row.description,
        logo_url: row.logo_url,
        banner_url: row.banner_url,
        theme_id: row.theme_id || "black-silver",
        primary_color: row.primary_color || "#0a0a0a",
        secondary_color: row.secondary_color || "#525252",
      });
      // Persist activated games: proper column when migration 66 is applied,
      // comma-joined primary_game fallback before that.
      try {
        const gamesToSave = parseGameKeys(row.games ?? row.primary_game);
        const up = await supabase
          .from("organizers")
          .update({ games: gamesToSave } as never)
          .eq("id", row.id);
        if (up.error) {
          await supabase
            .from("organizers")
            .update({ primary_game: gamesToSave.join(",") })
            .eq("id", row.id);
        }
      } catch {
        /* non-fatal: branding already saved */
      }
      toast.success("Branding saved to this organizer");
      void qc.invalidateQueries({ queryKey: ["organizer", slug] });
      void qc.invalidateQueries({ queryKey: ["active_organizers_page"] });
      void qc.invalidateQueries({ queryKey: ["org_card"] });
      void qc.invalidateQueries({ queryKey: ["org_community_links", row.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="relative aspect-[3/1] w-full bg-muted">
          {row.banner_url ? (
            <img src={row.banner_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full place-items-center text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-2"><ImageIcon className="h-4 w-4" /> No banner yet</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 p-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-muted ring-1 ring-border">
            {row.logo_url ? (
              <img src={row.logo_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-[10px] text-muted-foreground">Logo</span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-base font-bold">{row.name || "Organizer"}</p>
            <p className="truncate text-xs text-muted-foreground">{row.tagline || "Public page preview"}</p>
            <p className="truncate text-[11px] text-muted-foreground">/o/{slugSafe(row.slug)}</p>
          </div>
          <span className="ml-auto hidden rounded-full border border-border px-2.5 py-1 text-[10px] font-semibold uppercase text-muted-foreground sm:inline">
            This organizer only
          </span>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-4 flex items-center gap-2">
          <Palette className="h-4 w-4 text-sky-500" />
          <h3 className="text-sm font-semibold">Profile &amp; branding</h3>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <Field label="Display name">
              <Input value={row.name ?? ""} onChange={(e) => patch({ name: e.target.value })} />
            </Field>
            <Field label="Tagline">
              <Input value={row.tagline ?? ""} onChange={(e) => patch({ tagline: e.target.value })} />
            </Field>
            <Field label="About / description">
              <Textarea rows={5} value={row.description ?? ""} onChange={(e) => patch({ description: e.target.value })} />
            </Field>
            <Field label="Theme preset">
              <Select value={row.theme_id || "black-silver"} onValueChange={(v) => patch({ theme_id: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {THEMES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Activated games">
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Activated games">
                {listGames().map((g) => {
                  const active = selectedGames.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleGame(g.id)}
                      className={cn(
                        "flex min-h-[52px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition",
                        active
                          ? "border-sky-500 bg-sky-500/10 text-foreground ring-1 ring-sky-500/40"
                          : "border-border bg-muted/40 text-muted-foreground hover:border-sky-400/30",
                      )}
                    >
                      <span aria-hidden className="text-base leading-none">{g.theme.iconHint}</span>
                      <span className="min-w-0 flex-1 truncate">{g.name}</span>
                      {active ? <span className="text-[9px] font-bold uppercase tracking-wide text-sky-600 dark:text-sky-400">On</span> : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Games your community runs on — shown on your public page cards.
              </p>
            </Field>
            {unactivatedGames.length > 0 ? (
              <div className="rounded-xl border border-dashed border-border p-3">
                <p className="text-xs font-semibold">Host more games?</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Request activation for games your organizer doesn&apos;t run yet. The platform admin reviews each request.
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {unactivatedGames.map((g) => {
                    const sel = requestGames.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={sel}
                        onClick={() =>
                          setRequestGames((prev) =>
                            prev.includes(g.id) ? prev.filter((x) => x !== g.id) : [...prev, g.id],
                          )
                        }
                        className={cn(
                          "inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition",
                          sel
                            ? "border-amber-400/60 bg-amber-500/15 text-foreground ring-1 ring-amber-400/40"
                            : "border-border bg-muted/40 text-muted-foreground hover:border-amber-400/30",
                        )}
                      >
                        <span aria-hidden>{g.theme.iconHint}</span>
                        {g.name}
                      </button>
                    );
                  })}
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="mt-2.5 rounded-full bg-amber-500 px-4 font-semibold text-black hover:bg-amber-400"
                  disabled={!requestGames.length || reqBusy}
                  onClick={() => void sendGameRequest()}
                >
                  {reqBusy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Send activation request
                </Button>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Primary colour">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={row.primary_color || "#0a0a0a"}
                    onChange={(e) => patch({ primary_color: e.target.value })}
                    className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent"
                  />
                  <Input value={row.primary_color ?? ""} onChange={(e) => patch({ primary_color: e.target.value })} />
                </div>
              </Field>
              <Field label="Secondary colour">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={row.secondary_color || "#525252"}
                    onChange={(e) => patch({ secondary_color: e.target.value })}
                    className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent"
                  />
                  <Input value={row.secondary_color ?? ""} onChange={(e) => patch({ secondary_color: e.target.value })} />
                </div>
              </Field>
            </div>
          </div>
          <div className="space-y-4">
            <Field label="Logo">
              <ImageUpload value={row.logo_url} onChange={(u) => patch({ logo_url: u })} folder="branding" aspect="square" />
              <p className="mt-1 text-[11px] text-muted-foreground">Shown on your public page, cards, and PDF exports.</p>
            </Field>
            <Field label="Banner / cover image">
              <ImageUpload value={row.banner_url} onChange={(u) => patch({ banner_url: u })} folder="branding" aspect="wide" />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Persists to <code className="rounded bg-muted px-1">organizers.banner_url</code> and scales responsively.
              </p>
            </Field>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={() => window.location.reload()} disabled={saving}>Reset</Button>
          <Button onClick={() => void save()} disabled={saving} className="btn-primary-high-contrast">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save branding"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function slugSafe(value: string) {
  return (value || "").trim();
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
