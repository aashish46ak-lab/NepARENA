import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AdminSection, EmptyState } from "./AdminUI";
import { useCrud } from "./crud";
import { RowEditor, Field } from "./RowEditor";
import { archiveTournamentToHistory } from "@/components/tournament-manager/shared";
import {
  FORMAT_KIND_LABELS,
  VALORANT_MODES,
  formatConfigForGame,
  getGame,
  kindForBracketType,
  listGames,
  participantModeForValorant,
  resolveValorantMode,
  teamSizeForMode,
  type TournamentFormatKind,
  type ValorantMode,
} from "@/lib/games";
import { cn } from "@/lib/utils";
import type { Tournament } from "@/lib/supabase";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ImageUpload } from "@/components/ImageUpload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreVertical, Pencil, ImagePlus, Trash2, Settings2,
  Trophy, Radio, Loader2
} from "lucide-react";
import { toast } from "sonner";

const empty: Partial<Tournament> = {
  slug: "",
  name: "",
  description: "",
  banner_url: null,
  status: "upcoming",
  registration_open: false,
  prize_pool: "",
  game: "efootball",
  format_config: formatConfigForGame("efootball", "round_robin").config as unknown as Record<string, unknown>,
  bracket_type: "round_robin",
  max_players: null,
  registration_fee: 0,
  participants_count: 0,
  starts_at: null,
  ends_at: null,
};

export function TournamentsPanel({
  organizerId,
  gameId,
}: {
  organizerId?: string | null;
  gameId?: string | null;
}) {
  const navigate = useNavigate();
  const { rows, loading, create, update, remove } = useCrud<Tournament>(
    "tournaments",
    {
      invalidate: ["tournaments", "tournament_history", "hall_of_fame"],
      eq: organizerId ? { organizer_id: organizerId } : undefined,
    },
  );

  // Game switcher (dashboard top): list filters to the active game and
  // new tournaments default to that game's format preset.
  const visibleRows = gameId
    ? rows.filter((t) => getGame(t.game).id === gameId)
    : rows;
  const createInitial: Tournament = gameId
    ? {
        ...(empty as Tournament),
        game: gameId,
        bracket_type: formatConfigForGame(gameId, getGame(gameId).defaultFormat).bracket_type,
        format_config: formatConfigForGame(
          gameId,
          getGame(gameId).defaultFormat,
        ).config as unknown as Record<string, unknown>,
      }
    : (empty as Tournament);

  const [editing, setEditing] = useState<Tournament | null>(null);
  const [banner, setBanner] = useState<Tournament | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const openManage = (t: Tournament) => {
    navigate({
      to: "/admin/tournaments/$id",
      params: { id: t.id },
    });
  };

  /**
   * Optimistic Update Pattern: Status चेन्ज गर्दा Page Refresh नभई ठाउँको ठाउँ Status बदलिन
   */
  const changeStatus = async (
    tournament: Tournament,
    status: Tournament["status"],
  ) => {
    setUpdatingId(tournament.id);

    if (status === "completed") {
      try {
        const result = await archiveTournamentToHistory(tournament);
        
        // Optimistic State Update via crud.update
        const ok = await update(tournament.id, {
          status: "completed",
          registration_open: false,
          is_featured: false,
          ends_at: new Date().toISOString(),
        });

        if (ok) {
          toast.success(
            "Ended. History + HoF saved. Winner: " + (result?.winner || "N/A")
          );
        }
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "Failed to end tournament"
        );
      } finally {
        setUpdatingId(null);
      }
      return;
    }

    try {
      const ok = await update(tournament.id, {
        status,
        registration_open: status === "registration_open",
      });
      if (ok) toast.success("Status updated");
    } catch (e) {
      toast.error("Failed to update status");
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <AdminSection
      title="Tournament Overview"
      description="Create, edit and manage all tournaments."
      action={
        <RowEditor
          triggerVariant="create"
          triggerLabel="Create Tournament"
          title="Create Tournament"
          initial={createInitial}
          onSave={(v) =>
            create({ ...v, slug: v.slug || slugify(v.name) })
          }
        >
          {({ values, set }) => (
            <TournamentFields values={values} set={set} />
          )}
        </RowEditor>
      }
    >
      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground p-4">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading tournaments...
        </div>
      ) : visibleRows.length === 0 ? (
        <EmptyState
          message={
            gameId
              ? `No ${getGame(gameId).name} tournaments yet — create one and it will be set up with the ${getGame(gameId).name} format.`
              : "No tournaments created yet."
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleRows.map((t) => (
            <div
              key={t.id}
              className="rounded-xl border border-border/60 p-3 sm:p-4 bg-card/50 hover:bg-card/80 transition-colors"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                {/* Banner */}
                <div className="h-36 w-full sm:h-16 sm:w-28 rounded-lg overflow-hidden bg-secondary shrink-0 relative">
                  {t.banner_url ? (
                    <img
                      src={t.banner_url}
                      alt={t.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full grid place-items-center text-muted-foreground text-xs">
                      No banner
                    </div>
                  )}
                  {updatingId === t.id && (
                    <div className="absolute inset-0 bg-background/60 grid place-items-center">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    </div>
                  )}
                </div>

                {/* Text + menu */}
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1.5">
                      <h3 className="font-semibold text-base leading-snug break-words">
                        {t.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className="capitalize shrink-0"
                        >
                          {t.status === "completed"
                            ? "Ended"
                            : t.status.replace(/_/g, " ")}
                        </Badge>
                        {t.registration_open && (
                          <Badge className="bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/30 shrink-0">
                            Reg open
                          </Badge>
                        )}
                      </div>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 shrink-0"
                          disabled={updatingId === t.id}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEditing(t)}>
                          <Pencil className="h-4 w-4 mr-2" />
                          Edit Tournament
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setBanner(t)}>
                          <ImagePlus className="h-4 w-4 mr-2" />
                          Change Banner
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => openManage(t)}>
                          <Settings2 className="h-4 w-4 mr-2" />
                          Manage Tournament
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => changeStatus(t, "ongoing")}
                        >
                          <Radio className="h-4 w-4 mr-2 text-indigo-400" />
                          Set Ongoing
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => changeStatus(t, "completed")}
                        >
                          <Trophy className="h-4 w-4 mr-2 text-yellow-500" />
                          End Tournament
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => {
                            if (confirm("Delete " + t.name + "?"))
                              remove(t.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Players: {t.participants_count}</span>
                    {t.prize_pool && (
                      <span className="break-all">Prize: {t.prize_pool}</span>
                    )}
                    <span>
                      Fee: {Number(t.registration_fee ?? 0) > 0 ? "NPR " + Number(t.registration_fee).toLocaleString() : "Free"}
                    </span>
                    {t.max_players ? <span>Max: {t.max_players}</span> : null}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Dialog */}
      {editing && (
        <EditDialog
          tournament={editing}
          onClose={() => setEditing(null)}
          onSave={async (v) => {
            await update(editing.id, v);
          }}
        />
      )}

      {/* Banner Upload Dialog */}
      {banner && (
        <Dialog open onOpenChange={() => setBanner(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Tournament Banner</DialogTitle>
            </DialogHeader>
            <ImageUpload
              value={banner.banner_url}
              folder="tournaments"
              aspect="wide"
              onChange={async (url) => {
                await update(banner.id, {
                  banner_url: url,
                } as Partial<Tournament>);
                setBanner({ ...banner, banner_url: url });
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </AdminSection>
  );
}

function EditDialog({
  tournament,
  onClose,
  onSave,
}: {
  tournament: Tournament;
  onClose: () => void;
  onSave: (v: Partial<Tournament>) => Promise<unknown>;
}) {
  const [values, setValues] = useState<Tournament>(tournament);
  const [saving, setSaving] = useState(false);

  const updateValue = (v: Partial<Tournament>) => {
    setValues((old) => ({ ...old, ...v }));
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Tournament</DialogTitle>
        </DialogHeader>
        <TournamentFields values={values} set={updateValue} />
        <div className="flex justify-end gap-3 mt-5">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={saving}
            className="btn-primary-high-contrast"
            onClick={async () => {
              setSaving(true);
              await onSave(values);
              setSaving(false);
              onClose();
            }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Save Changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const MODE_LABELS: Record<string, string> = {
  solo: "Solo",
  duo: "Duo",
  squad: "Squad (4)",
  team_5v5: "Team 5v5",
  "1v1": "1v1 (Individual)",
};

function TournamentFields({
  values,
  set,
}: {
  values: Tournament;
  set: (v: Partial<Tournament>) => void;
}) {
  const game = getGame(values.game);
  const kind = kindForBracketType(values.bracket_type);
  const currentMode =
    (values.format_config as { gameMode?: string } | null)?.gameMode ?? game.defaultMode;

  const applyGame = (gameId: string) => {
    const g = getGame(gameId);
    const fc = formatConfigForGame(g.id, g.defaultFormat);
    set({
      game: g.id,
      bracket_type: fc.bracket_type,
      format_config: fc.config as unknown as Record<string, unknown>,
    });
  };

  const applyFormat = (k: TournamentFormatKind) => {
    const fc = formatConfigForGame(game.id, k);
    fc.config.gameMode = currentMode;
    set({
      bracket_type: fc.bracket_type,
      format_config: fc.config as unknown as Record<string, unknown>,
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          1 · Select Game
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="radiogroup" aria-label="Game">
          {listGames().map((g) => {
            const selected = g.id === game.id;
            return (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => applyGame(g.id)}
                className={cn(
                  "flex min-h-[92px] flex-col items-start gap-1 rounded-2xl border p-3 text-left transition",
                  selected
                    ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/50"
                    : "border-border bg-muted/40 hover:border-sky-400/40 hover:bg-muted",
                )}
              >
                <span className="text-2xl leading-none" aria-hidden>{g.theme.iconHint}</span>
                <span className="text-sm font-semibold text-foreground">{g.name}</span>
                <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">{g.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="2 · Format">
          <Select value={kind} onValueChange={(v) => applyFormat(v as TournamentFormatKind)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {game.formats.map((k) => (
                <SelectItem key={k} value={k}>
                  {FORMAT_KIND_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {game.id === "valorant" ? (
          <Field label="Valorant Mode">
            <Select
              value={resolveValorantMode({
                game_config: values.game_config as Record<string, unknown> | null,
                format_config: values.format_config as Record<string, unknown> | null,
              })}
              onValueChange={(v) => {
                const mode = v as ValorantMode;
                set({
                  format_config: {
                    ...((values.format_config as Record<string, unknown> | null) ?? {}),
                    gameMode: participantModeForValorant(mode),
                    valorantMode: mode,
                    teamSize: teamSizeForMode(mode),
                  },
                  game_config: {
                    ...((values.game_config as Record<string, unknown> | null) ?? {}),
                    participant_mode: mode,
                    team_size: teamSizeForMode(mode),
                  },
                });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(VALORANT_MODES).map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label} ({m.teamSize}v{m.teamSize})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Field label="Participant Mode">
            <Select
              value={currentMode}
              onValueChange={(v) =>
                set({
                  format_config: {
                    ...((values.format_config as Record<string, unknown> | null) ?? {}),
                    gameMode: v,
                  },
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {game.participantModes.map((m) => (
                  <SelectItem key={m} value={m}>
                    {MODE_LABELS[m] ?? m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {kind === "double_elimination" ? (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2">
          <Switch
            checked={Boolean((values.format_config as { grandFinalReset?: boolean } | null)?.grandFinalReset)}
            onCheckedChange={(v) =>
              set({
                format_config: {
                  ...((values.format_config as Record<string, unknown> | null) ?? {}),
                  grandFinalReset: v,
                },
              })
            }
          />
          <span className="text-sm font-medium">
            Grand final reset match{" "}
            <span className="font-normal text-muted-foreground">(if lower-bracket champion wins the first final)</span>
          </span>
        </label>
      ) : null}
      <p className="-mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Public registration for {game.name} will ask for: {game.registrationFields.map((f) => f.label).join(", ")}.
      </p>

      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">3 · Tournament Details</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tournament Name">
          <Input
            value={values.name ?? ""}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field label="Slug">
          <Input
            value={values.slug ?? ""}
            onChange={(e) => set({ slug: e.target.value })}
          />
        </Field>
      </div>

      <Field label="Description">
        <Textarea
          rows={4}
          value={values.description ?? ""}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>

      <Field label="Tournament Banner">
        <ImageUpload
          value={values.banner_url}
          folder="tournaments"
          aspect="wide"
          onChange={(url) => set({ banner_url: url })}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Status">
          <Select
            value={values.status}
            onValueChange={(v) =>
              set({ status: v as Tournament["status"] })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="registration_open">
                Registration Open
              </SelectItem>
              <SelectItem value="ongoing">Ongoing</SelectItem>
              <SelectItem value="completed">Ended</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Prize Pool">
          <Input
            value={values.prize_pool ?? ""}
            onChange={(e) => set({ prize_pool: e.target.value })}
          />
        </Field>
        <Field label="Players">
          <Input
            type="number"
            value={values.participants_count ?? 0}
            onChange={(e) =>
              set({ participants_count: Number(e.target.value) })
            }
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Max Players">
          <Input
            type="number"
            min={0}
            placeholder="Unlimited"
            value={values.max_players ?? ""}
            onChange={(e) =>
              set({
                max_players: e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
        </Field>
        <Field label="Registration Fee (NPR)">
          <Input
            type="number"
            min={0}
            value={values.registration_fee ?? 0}
            onChange={(e) => set({ registration_fee: Number(e.target.value) })}
          />
        </Field>
      </div>

      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">4 · Schedule &amp; Entry</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start Date">
          <Input
            type="datetime-local"
            value={
              values.starts_at ? values.starts_at.slice(0, 16) : ""
            }
            onChange={(e) =>
              set({
                starts_at: e.target.value
                  ? new Date(e.target.value).toISOString()
                  : null,
              })
            }
          />
        </Field>
        <Field label="End Date">
          <Input
            type="datetime-local"
            value={values.ends_at ? values.ends_at.slice(0, 16) : ""}
            onChange={(e) =>
              set({
                ends_at: e.target.value
                  ? new Date(e.target.value).toISOString()
                  : null,
              })
            }
          />
        </Field>
      </div>

      <label className="flex items-center gap-3 mt-4 cursor-pointer">
        <Switch
          checked={values.registration_open}
          onCheckedChange={(v) => set({ registration_open: v })}
        />
        <span className="text-sm font-medium">Registration Open</span>
      </label>
    </div>
  );
}

function slugify(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
      }
          
