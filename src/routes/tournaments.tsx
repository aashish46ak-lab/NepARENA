import {
  createFileRoute,
  Link,
  Outlet,
  useMatchRoute,
} from "@tanstack/react-router";
import { buildSeoHead } from "@/lib/seo";
import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { OrganizerSubnav } from "@/components/OrganizerSubnav";
import { useTournaments } from "@/hooks/useContent";
import { useAuth } from "@/hooks/useAuth";
import { supabase, type Tournament } from "@/lib/supabase";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Trophy,
  Users,
  Award,
  Calendar,
  UserPlus,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { TournamentGridSkeleton } from "@/components/PageSkeletons";
import { handleError } from "@/lib/security";
import { getGame, listGames } from "@/lib/games";

export const Route = createFileRoute("/tournaments")({
  validateSearch: (s: Record<string, unknown>): { game?: string } => ({
    game: typeof s.game === "string" && s.game ? s.game : undefined,
  }),
  head: () => ({
    ...buildSeoHead({
      title: "Live & Upcoming Esports Tournaments",
      description:
        "Browse live, upcoming, and completed esports tournaments in Nepal on NepARENA — eFootball, Free Fire, PUBG, Valorant, Chess and more. Register online, follow brackets, and track standings.",
      path: "/tournaments",
      keywords:
        "tournament hosting nepal, esports tournament nepal, efootball tournament, free fire tournament nepal, pubg tournament nepal, valorant tournament, chess tournament online, online tournament registration, live brackets, tournament standings, NepARENA tournaments, host tournament",
    }),
  }),
  component: TournamentsLayout,
});

function TournamentsLayout() {
  const matchRoute = useMatchRoute();
  const isDetail = matchRoute({ to: "/tournaments/$id", fuzzy: false });
  if (isDetail) return <Outlet />;
  return <TournamentsList />;
}

function TournamentsList() {
  const { game: gameParam } = Route.useSearch();
  const gameDef = gameParam ? getGame(gameParam) : null;
  const { data: all = [], isLoading } = useTournaments();
  const [filter, setFilter] = useState<"all" | "live" | "upcoming" | "completed">("all");

  const liveStatuses = new Set(["live", "ongoing", "in_progress"]);
  const upcomingStatuses = new Set([
    "upcoming",
    "registration_open",
    "registration_closed",
    "scheduled",
    "draft",
  ]);
  const completedStatuses = new Set(["completed", "finished", "cancelled"]);

  const list = all.filter((t) => {
    if (gameDef && getGame(t.game).id !== gameDef.id) return false;
    const s = String(t.status).toLowerCase();
    if (filter === "live") return liveStatuses.has(s);
    if (filter === "upcoming")
      return upcomingStatuses.has(s) || (!liveStatuses.has(s) && !completedStatuses.has(s));
    if (filter === "completed") return completedStatuses.has(s);
    return true;
  });

  return (
    <PageShell force="organizer" hideChrome>
      <OrganizerSubnav title="Tournaments" />
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-2">
        <h1 className="text-2xl font-bold text-foreground">Tournaments</h1>
        <p className="mt-1 text-sm text-muted-foreground">Live, upcoming, and completed events on NepARENA.</p>
        {gameDef ? (
          <div className="mt-2.5 flex items-center gap-2">
            <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-semibold text-sky-700 dark:text-sky-300">
              <span aria-hidden>{gameDef.theme.iconHint}</span>
              {gameDef.name}
              <a href="/tournaments" aria-label="Clear game filter" className="ml-0.5 grid h-5 w-5 place-items-center rounded-full hover:bg-sky-500/20">
                ×
              </a>
            </span>
          </div>
        ) : null}

        <div className="mt-4 flex gap-1.5 overflow-x-auto scrollbar-none" aria-label="Filter by game">
          {listGames().map((g) => (
            <Link
              key={g.id}
              to="/tournaments"
              search={{ game: gameDef?.id === g.id ? undefined : g.id }}
              className={
                gameDef?.id === g.id
                  ? "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-sky-500 px-3 text-xs font-semibold text-white"
                  : "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted px-3 text-xs font-semibold text-muted-foreground hover:bg-muted"
              }
            >
              <span aria-hidden>{g.theme.iconHint}</span>
              {g.shortName}
            </Link>
          ))}
        </div>

        <div className="mt-2 flex gap-1.5 overflow-x-auto scrollbar-none">
          {(
            [
              ["all", "All"],
              ["live", "Live"],
              ["upcoming", "Upcoming"],
              ["completed", "Completed"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={
                filter === id
                  ? "shrink-0 rounded-full bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
                  : "shrink-0 rounded-full border border-border bg-muted px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted"
              }
            >
              {label}
            </button>
          ))}
        </div>

        {isLoading && <TournamentGridSkeleton count={4} />}

        {!isLoading && list.length === 0 && (
          <div className="mt-8 rounded-2xl border border-dashed border-border bg-muted p-8 text-center">
            <p className="text-sm font-medium text-foreground">No tournaments here</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Explore organizers to find communities running events.
            </p>
            <Link
              to="/organizers"
              className="mt-4 inline-flex rounded-full border border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200"
            >
              Explore organizers
            </Link>
          </div>
        )}

        <div className="mt-6 space-y-4">
          {list.map((t) => (
            <TournamentCard key={t.id} tournament={t} />
          ))}
        </div>
      </div>
    </PageShell>
  );
}

function TournamentCard({ tournament: t }: { tournament: Tournament }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<
    "none" | "pending" | "approved" | "rejected"
  >("none");

  const isRegOpen =
    !!t.registration_open ||
    ["registration_open", "open", "registration", "upcoming"].includes(
      String(t.status || "").toLowerCase(),
    );

  useEffect(() => {
    if (!user) {
      setJoined("none");
      return;
    }
    void (async () => {
      const { data } = await supabase
        .from("tournament_participants")
        .select("status")
        .eq("tournament_id", t.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!data) setJoined("none");
      else if (data.status === "approved") setJoined("approved");
      else if (data.status === "rejected") setJoined("rejected");
      else setJoined("pending");
    })();
  }, [user?.id, t.id]);

  const requestJoin = async () => {
    if (!user) {
      toast.message("Sign in to join tournaments");
      return;
    }
    setBusy(true);
    try {
      const { data: existing } = await supabase
        .from("tournament_participants")
        .select("id, status")
        .eq("tournament_id", t.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (existing) {
        if (existing.status === "approved") {
          setJoined("approved");
          toast.message("You are already registered");
        } else if (existing.status === "rejected") {
          setJoined("rejected");
          toast.error("Previous request was rejected");
        } else {
          setJoined("pending");
          toast.message("Request already pending");
        }
        return;
      }
      const { data: inserted, error } = await supabase
        .from("tournament_participants")
        .insert({
          tournament_id: t.id,
          user_id: user.id,
          player_name: user.email?.split("@")[0] ?? "Player",
          status: "pending",
        })
        .select("id, status")
        .single();
      if (error) {
        toast.error(handleError(error, "tournaments.joinRequest"));
        return;
      }
      if (inserted && inserted.status !== "pending") {
        await supabase
          .from("tournament_participants")
          .update({ status: "pending" })
          .eq("id", inserted.id);
      }
      setJoined("pending");
      toast.success("Join request sent");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-muted">
      <Link to="/tournaments/$id" params={{ id: t.id }} className="flex gap-3 p-3 sm:gap-4 sm:p-4">
        <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted sm:h-16 sm:w-16">
          {t.banner_url ? (
            <img src={t.banner_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <Trophy className="h-6 w-6 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className="border-border bg-muted text-[10px] capitalize text-muted-foreground sm:text-xs">
              {String(t.status).replace(/_/g, " ")}
            </Badge>
            {isRegOpen && (
              <Badge className="border-emerald-500/30 bg-emerald-500/15 text-[10px] text-emerald-600 dark:text-emerald-300 sm:text-xs">
                Registration open
              </Badge>
            )}
          </div>
          <h3 className="line-clamp-2 break-words text-base font-bold leading-snug text-foreground sm:text-lg">
            {t.name}
          </h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:text-sm">
            {t.prize_pool && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Award className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[120px] truncate sm:max-w-none">{t.prize_pool}</span>
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-1">
              <Users className="h-3.5 w-3.5 shrink-0" />
              {t.participants_count} players
            </span>
            {t.starts_at && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                {new Date(t.starts_at).toLocaleDateString()}
              </span>
            )}
          </div>
        </div>
      </Link>
      <div className="border-t border-border px-3 pb-3 pt-0 sm:px-4 sm:pb-4">
        <div className="pt-3">
          {joined === "approved" ? (
            <div className="inline-flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> You are registered
            </div>
          ) : joined === "pending" ? (
            <div className="inline-flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-300">
              <Loader2 className="h-4 w-4 shrink-0" /> Request pending
            </div>
          ) : joined === "rejected" ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">Previous request was rejected</p>
          ) : isRegOpen ? (
            <Button
              type="button"
              className="w-full bg-foreground text-black hover:bg-white sm:w-auto"
              disabled={busy}
              onClick={requestJoin}
            >
              {busy ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="mr-1.5 h-4 w-4" />
              )}
              Request to join
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">Registration closed</p>
          )}
        </div>
      </div>
    </div>
  );
}
