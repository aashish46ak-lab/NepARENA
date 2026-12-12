import { useState } from "react";
import { supabase, type Profile, type Tournament, type TournamentParticipant } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ImageUpload } from "@/components/ImageUpload";
import { Check, Loader2, Search, Trash2, UserPlus, Users, X, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import type { TournamentData } from "./shared";
import { InvitationsTab } from "./InvitationsTab";
import { handleError, safeOrFilter, sanitizeFilterValue } from "@/lib/security";
import { captainRiotId, parseRoster } from "@/lib/games/valorant";

interface Props {
  tournament: Tournament;
  data: TournamentData;
}

export function PlayersTab({ tournament, data }: Props) {
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [logoEdit, setLogoEdit] = useState<TournamentParticipant | null>(null);

  const statsOf = (id: string) => data.standings.find((s) => s.participant_id === id);

  const setStatus = async (p: TournamentParticipant, status: "approved" | "rejected") => {
    const { error } = await supabase
      .from("tournament_participants")
      .update({ status })
      .eq("id", p.id);
    if (error) return toast.error(handleError(error, "PlayersTab.setStatus"));
    toast.success(
      status === "approved"
        ? p.player_name + " approved"
        : p.player_name + " rejected",
    );
    void logActivity("player." + status, {
      tournament: tournament.name,
      player: p.player_name,
    });
    data.reload();
  };

  const remove = async (p: TournamentParticipant) => {
    if (!confirm("Remove " + p.player_name + " from this tournament?")) return;
    const { error } = await supabase
      .from("tournament_participants")
      .delete()
      .eq("id", p.id);
    if (error) return toast.error(handleError(error, "PlayersTab.remove"));
    toast.success("Player removed");
    data.reload();
  };

  const updateLogo = async (p: TournamentParticipant, url: string | null) => {
    if (p.user_id) {
      toast.error("Registered members use their profile photo");
      return;
    }
    const { error } = await supabase
      .from("tournament_participants")
      .update({ photo_url: url })
      .eq("id", p.id);
    if (error) return toast.error(handleError(error, "PlayersTab.updateLogo"));
    toast.success("Logo updated");
    setLogoEdit(null);
    data.reload();
  };

  const pending = data.players.filter((p) => p.status === "pending");
  const filtered = data.players.filter((p) => {
    const club = p.club ?? "";
    return !q || (p.player_name + " " + club).toLowerCase().includes(q.toLowerCase());
  });

  return (
    <>
      <InvitationsTab tournament={tournament} data={data} />
      <div className="space-y-4 pt-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by club or player name"
            className="pl-9"
          />
        </div>
        <Button
          className="btn-primary-high-contrast"
          onClick={() => setAddOpen(true)}
        >
          <UserPlus className="h-4 w-4 mr-1.5" /> Add player
        </Button>
      </div>

      {/* Join requests — from public "Request to join" */}
      {pending.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-amber-600 dark:text-amber-300">
            Join requests ({pending.length})
          </h3>
          {pending.map((p) => {
            const prof = p.user_id ? data.profiles.get(p.user_id) : undefined;
            const avatar = p.photo_url ?? prof?.avatar_url ?? null;
const riotId = captainRiotId(p as unknown as { riot_id?: string | null; roster?: unknown });
const rosterIds = parseRoster((p as unknown as { roster?: unknown }).roster);
            return (
              <div
                key={p.id}
                className="glass rounded-xl p-3 flex flex-wrap items-center gap-3 border border-amber-500/30"
              >
                <Avatar className="h-11 w-11 shrink-0">
                  <AvatarImage src={avatar ?? undefined} />
                  <AvatarFallback className="bg-gradient-brand text-primary-foreground text-xs">
                    {(p.club || p.player_name).slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-brand-glow truncate">
                    {p.club || "No club"}
                  </div>
                  <div className="text-sm text-muted-foreground truncate">
                    {p.player_name}
                    {prof?.username ? " · @" + prof.username : ""}
                  </div>
                  {riotId ? (
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {riotId}
                      {rosterIds.length > 1 ? ` · squad of ${rosterIds.length}` : ""}
                    </div>
                  ) : null}
                </div>
                <Badge className="text-amber-600 dark:text-amber-300 border-amber-500/40" variant="outline">
                  pending
                </Badge>
                <div className="flex gap-1.5 ml-auto">
                  <Button
                    size="sm"
                    className="bg-emerald-600/80 hover:bg-emerald-600"
                    onClick={() => setStatus(p, "approved")}
                  >
                    <Check className="h-3.5 w-3.5 mr-1" /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setStatus(p, "rejected")}
                  >
                    <X className="h-3.5 w-3.5 mr-1" /> Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => remove(p)}
                    title="Delete request"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {filtered.length === 0 && pending.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center text-sm text-muted-foreground">
          No players yet. Add players manually, or wait for public join requests.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered
            .filter((p) => p.status !== "pending")
            .map((p) => {
              const prof = p.user_id ? data.profiles.get(p.user_id) : undefined;
              const avatar = p.photo_url ?? prof?.avatar_url ?? null;
const riotId = captainRiotId(p as unknown as { riot_id?: string | null; roster?: unknown });
const rosterIds = parseRoster((p as unknown as { roster?: unknown }).roster);
              const club = p.club ?? prof?.favourite_club ?? null;
              const playerName = p.player_name;
              const st = statsOf(p.id);
              const isManual = !p.user_id;

              return (
                <div
                  key={p.id}
                  className="glass rounded-xl p-3 flex flex-wrap items-center gap-3"
                >
                  <button
                    type="button"
                    className="relative shrink-0"
                    onClick={() => isManual && setLogoEdit(p)}
                    title={
                      isManual
                        ? "Update logo"
                        : "Profile photo (registered member)"
                    }
                  >
                    <Avatar className="h-11 w-11">
                      <AvatarImage src={avatar ?? undefined} />
                      <AvatarFallback className="bg-gradient-brand text-primary-foreground text-xs">
                        {(club || playerName).slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {isManual && (
                      <span className="absolute -bottom-1 -right-1 rounded-full bg-secondary p-0.5 border border-border">
                        <ImagePlus className="h-3 w-3" />
                      </span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-brand-glow truncate">
                      {club || "No club"}
                    </div>
                    <div className="text-sm text-muted-foreground truncate">
                      {playerName}
                    </div>
                    {riotId ? (
                      <div className="font-mono text-[11px] text-muted-foreground">{riotId}</div>
                    ) : null}
                    {rosterIds.length > 1 ? (
                      <details className="mt-0.5">
                        <summary className="cursor-pointer text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                          Squad roster ({rosterIds.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5">
                          {rosterIds.map((r) => (
                            <li key={r} className="font-mono text-[11px] text-muted-foreground">{r}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>

                  <Badge
                    variant={p.status === "approved" ? "default" : "outline"}
                    className={
                      p.status === "approved"
                        ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-300"
                        : p.status === "rejected"
                          ? "text-destructive border-destructive/40"
                          : "text-amber-600 dark:text-amber-300 border-amber-500/40"
                    }
                  >
                    {p.status}
                  </Badge>

                  {st && (
                    <div className="hidden sm:flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>P{st.played}</span>
                      <span className="text-emerald-600 dark:text-emerald-300">W{st.won}</span>
                      <span>D{st.drawn}</span>
                      <span className="text-rose-600 dark:text-rose-300">L{st.lost}</span>
                      <span className="font-bold text-foreground">
                        {st.points} pts
                      </span>
                    </div>
                  )}

                  <div className="flex gap-1.5 ml-auto">
                    {isManual && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setLogoEdit(p)}
                      >
                        <ImagePlus className="h-3.5 w-3.5 mr-1" /> Logo
                      </Button>
                    )}
                    {p.status === "rejected" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStatus(p, "approved")}
                      >
                        <Check className="h-3.5 w-3.5 mr-1" /> Approve
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => remove(p)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      <AddPlayerDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        tournament={tournament}
        data={data}
      />

      {logoEdit && !logoEdit.user_id && (
        <Dialog open onOpenChange={() => setLogoEdit(null)}>
          <DialogContent className="glass max-w-md">
            <DialogHeader>
              <DialogTitle>Update logo — {logoEdit.player_name}</DialogTitle>
            </DialogHeader>
            <ImageUpload
              value={logoEdit.photo_url ?? null}
              folder="players"
              aspect="square"
              onChange={(url) => updateLogo(logoEdit, url)}
            />
            <p className="text-xs text-muted-foreground">
              JPG / PNG / WEBP. Only manual players can change logo here.
            </p>
          </DialogContent>
        </Dialog>
      )}
    </div>
    </>
  );
}

function AddPlayerDialog({
  open,
  onOpenChange,
  tournament,
  data,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  tournament: Tournament;
  data: TournamentData;
}) {
  const [name, setName] = useState("");
  const [club, setClub] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [memberQ, setMemberQ] = useState("");
  const [members, setMembers] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);

  const participantIds = new Set(
    data.players.map((p) => p.user_id).filter(Boolean),
  );

  const addManual = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("tournament_participants").insert({
      tournament_id: tournament.id,
      player_name: sanitizeFilterValue(name.trim()),
      club: sanitizeFilterValue(club.trim()) || null,
      photo_url: photoUrl,
      status: "approved",
    });
    setBusy(false);
    if (error) return toast.error(handleError(error, "PlayersTab.addManual"));
    toast.success(name + " added");
    setName("");
    setClub("");
    setPhotoUrl(null);
    data.reload();
  };

  const searchMembers = async (needle: string) => {
    setMemberQ(needle);
    if (!needle.trim()) {
      setMembers([]);
      return;
    }
    setSearching(true);
    const { data: rows } = await supabase
      .from("profiles")
      .select("*")
      .or(safeOrFilter({ username: needle, full_name: needle, favourite_club: needle }))
      .eq("is_suspended", false)
      .limit(8);
    setMembers(
      ((rows ?? []) as Profile[]).filter((p) => !participantIds.has(p.id)),
    );
    setSearching(false);
  };

  const addMember = async (p: Profile) => {
    const { error } = await supabase.from("tournament_participants").insert({
      tournament_id: tournament.id,
      user_id: p.id,
      player_name: p.full_name || p.username || "Player",
      club: p.favourite_club,
      photo_url: p.avatar_url,
      status: "approved",
    });
    if (error) {
      return toast.error(
        error.message.includes("duplicate")
          ? "Already a participant"
          : handleError(error, "PlayersTab.addMember"),
      );
    }
    toast.success((p.full_name || p.username || "Player") + " added");
    setMembers((m) => m.filter((x) => x.id !== p.id));
    data.reload();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add player</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Manual entry (direct add)
          </p>
          <div className="flex gap-2">
            <Input
              placeholder="Player name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              placeholder="Club name"
              value={club}
              onChange={(e) => setClub(e.target.value)}
            />
          </div>

          <div>
            <p className="text-xs text-muted-foreground mb-2">
              Logo (JPG / PNG / WEBP)
            </p>
            <ImageUpload
              value={photoUrl}
              folder="players"
              aspect="square"
              onChange={(url) => setPhotoUrl(url)}
            />
          </div>

          <Button
            size="sm"
            onClick={addManual}
            disabled={busy || !name.trim()}
            className="btn-primary-high-contrast"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <UserPlus className="h-4 w-4 mr-1.5" /> Add manually
              </>
            )}
          </Button>
        </div>

        <div className="space-y-3 pt-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Add registered member (direct)
          </p>
          <Input
            placeholder="Search by name, username or club"
            value={memberQ}
            onChange={(e) => searchMembers(e.target.value)}
          />
          {searching && <Loader2 className="h-4 w-4 animate-spin" />}
          <div className="space-y-2">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex items-center gap-3 rounded-xl border border-border/60 p-2.5"
              >
                <Avatar className="h-8 w-8">
                  <AvatarImage src={m.avatar_url ?? undefined} />
                  <AvatarFallback className="bg-gradient-brand text-primary-foreground text-[10px]">
                    {(m.favourite_club || m.full_name || m.username || "P")
                      .slice(0, 2)
                      .toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-brand-glow truncate">
                    {m.favourite_club || "No club"}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {m.full_name || m.username}
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => addMember(m)}>
                  Add
                </Button>
              </div>
            ))}
            {memberQ && !searching && members.length === 0 && (
              <p className="text-xs text-muted-foreground">No matching members.</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
