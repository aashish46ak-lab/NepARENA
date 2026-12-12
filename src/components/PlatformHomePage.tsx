/**
 * Homepage — phone: single column; tablet/desktop: wider + side rail.
 */
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { PageShell } from "@/components/PageShell";
import { PlatformTopBar } from "@/components/PlatformTopBar";
import { GlobalSearchBar } from "@/components/GlobalSearch";
import { SocialFeed } from "@/components/SocialFeed";
import { StreakAssistant } from "@/components/StreakAssistant";
import { CreatePostModal } from "@/components/CreatePostModal";
import { Newspaper } from "lucide-react";
import { StoriesRow } from "@/components/StoriesRow";
import { cn } from "@/lib/utils";
import { HomeTournamentStrip } from "@/components/HomeTournamentStrip";
import { PendingMatchesPanel } from "@/components/PendingMatchesPanel";
import { useAuth } from "@/hooks/useAuth";
import { ActiveForms } from "@/components/forms/ActiveForms";
import { useQuery } from "@tanstack/react-query";
import { listActiveOrganizers, listFollowedOrganizerIds } from "@/lib/organizers";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getGame } from "@/lib/games";
import {
  Home, Building2, MessageCircle, Gamepad2, Trophy, ClipboardList, LayoutDashboard, Star, ChevronRight,
} from "lucide-react";

const shell =
  "mx-auto w-full max-w-md px-3 sm:max-w-2xl sm:px-4 md:max-w-3xl lg:max-w-5xl lg:px-6";

export function PlatformHomePage() {
  const { user } = useAuth();
  const [postOpen, setPostOpen] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [feedMode, setFeedMode] = useState<"for_you" | "following">("for_you");

  return (
    <PageShell force="platform" hideChrome>
      {/* Desktop homepage has its own 3-column chrome (no top navbar);
          the top bar still shows on mobile here and on every other page. */}
      <PlatformTopBar showLogo className="lg:hidden" onCreatePost={user ? () => setPostOpen(true) : undefined} />
      {user && <StreakAssistant />}

      <div className="sticky top-0 z-30 border-b border-border bg-background/90 py-2.5 backdrop-blur-xl sm:py-3">
        <div className={shell}>
          <GlobalSearchBar />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1680px] px-3 pb-8 pt-3 sm:px-4 lg:px-8 lg:pt-5 xl:px-10 2xl:max-w-none">
        <div className="lg:grid lg:grid-cols-[minmax(248px,300px)_minmax(0,600px)_minmax(248px,300px)] lg:justify-between lg:gap-5 xl:grid-cols-[minmax(280px,340px)_minmax(0,640px)_minmax(280px,340px)] xl:gap-8">
          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] w-full min-w-0 space-y-4 overflow-x-hidden overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <HomeTournamentStrip variant="stack" />
              <TopOrganizersCard />
            </div>
          </aside>
        <div className="mx-auto w-full min-w-0 max-w-[640px] lg:mx-0 lg:justify-self-center">
          {user && (
            <div className="mb-3">
              <StoriesRow />
            </div>
          )}

          <div className="lg:hidden" data-onboard="tournament-strip">
            <HomeTournamentStrip />
          </div>

          {user && <PendingMatchesPanel />}

          <ActiveForms title="Open registrations" layout="grid2" searchable />

          <section className="border-b border-border lg:border-0" data-onboard="feed">
            <div className="pb-4 pt-4 lg:pt-0">
              <div className="mb-3 flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-foreground sm:text-base">Feed</h2>
                <Link to="/feed" className="ml-auto text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline sm:text-sm">
                  Open full feed
                </Link>
              </div>

              <div className="mb-4 flex gap-1 rounded-full border border-border bg-muted/40 p-1">
                {(
                  [
                    ["for_you", "For You"],
                    ["following", "Following"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setFeedMode(id);
                      setFeedKey((k) => k + 1);
                    }}
                    className={cn(
                      "flex-1 rounded-full py-1.5 text-xs font-semibold transition sm:text-sm",
                      feedMode === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <SocialFeed key={`${feedMode}-${feedKey}`} mode={feedMode} />
            </div>
          </section>

          <section className="mt-8 border-t border-border pt-6" aria-label="About NepARENA">
            <h2 className="text-base font-bold text-foreground sm:text-lg">
              Esports tournament hosting in Nepal
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              NepARENA is a free online tournament hosting platform built in Itahari, Nepal by{" "}
              <Link to="/ownership" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
                Ashish Khadka
              </Link>
              . Organizers from across Nepal host eFootball, Free Fire, PUBG/BGMI, MLBB, EA FC,
              Valorant and Chess tournaments with registration forms, live brackets, standings and
              manual payment verification — no spreadsheets or scattered group chats.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Players can discover cups on the{" "}
              <Link to="/tournaments" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
                tournaments page
              </Link>
              , follow their favourite{" "}
              <Link to="/organizers" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
                organizers
              </Link>
              , register from their phone, and track results, standings and payments in one place.
              Running your own community?{" "}
              <Link to="/become-organizer" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
                Become an organizer
              </Link>{" "}
              and launch your first tournament in minutes.
            </p>
          </section>
        </div>

          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] w-full min-w-0 overflow-x-hidden overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <HomeLeftRail />
            </div>
          </aside>
        </div>
      </div>

      {user && (
        <CreatePostModal open={postOpen} onOpenChange={setPostOpen} onPosted={() => setFeedKey((k) => k + 1)} />
      )}
    </PageShell>
  );
}

function HomeLeftRail() {
  const { user, profile } = useAuth();
  const { data: followedIds = [] } = useQuery({
    queryKey: ["followed_org_ids", user?.id],
    enabled: !!user?.id,
    queryFn: () => listFollowedOrganizerIds(user!.id),
  });
  const { data: organizers = [] } = useQuery({
    queryKey: ["active_organizers_page"],
    queryFn: listActiveOrganizers,
  });
  const { data: unread = 0 } = useQuery({
    queryKey: ["home_left_unread", user?.id],
    enabled: !!user?.id,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("dm_threads").select("unread_count").eq("user_id", user!.id);
      return ((data ?? []) as { unread_count?: number | null }[]).reduce(
        (acc, r) => acc + (Number(r.unread_count) || 0),
        0,
      );
    },
  });

  const followedOrgs = organizers.filter((o) => followedIds.includes(o.id)).slice(0, 5);
  const displayName = profile?.full_name || profile?.username || user?.email?.split("@")[0] || "Player";

  const items = [
    { to: "/" as const, label: "Home", icon: Home, search: undefined as never },
    { to: "/feed" as const, label: "Feed", icon: Newspaper, search: undefined as never },
    { to: "/organizers" as const, label: "Organizers", icon: Building2, search: undefined as never },
    { to: "/tournaments" as const, label: "Tournaments", icon: Trophy, search: undefined as never },
    { to: "/messages" as const, label: "Messages", icon: MessageCircle, search: undefined as never, badge: unread },
    { to: "/games" as const, label: "Games", icon: Gamepad2, search: undefined as never },
    { to: "/my-registrations" as const, label: "My Registrations", icon: ClipboardList, search: undefined as never },
    ...(user
      ? [{ to: "/dashboard" as const, label: "Organizer Dashboard", icon: LayoutDashboard, search: { t: "dashboard" } as never }]
      : []),
    { to: "/become-organizer" as const, label: "Become an Organizer", icon: Star, search: undefined as never },
  ];

  return (
    <nav aria-label="Shortcuts" className="w-full min-w-0 space-y-4">
      {user ? (
        <Link
          to="/members/$id"
          params={{ id: user.id }}
          className="flex min-h-[52px] items-center gap-3 rounded-2xl px-2.5 transition hover:bg-muted"
        >
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarImage src={profile?.avatar_url ?? undefined} />
            <AvatarFallback>{displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{displayName}</span>
            <span className="block text-xs text-muted-foreground">View profile</span>
          </span>
        </Link>
      ) : (
        <Link
          to="/auth"
          className="flex min-h-[52px] items-center justify-center rounded-2xl bg-sky-500 px-4 text-sm font-semibold text-white transition hover:bg-sky-600"
        >
          Sign in to NepARENA
        </Link>
      )}

      <div className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              to={item.to}
              {...(item.search ? { search: item.search } : {})}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-2.5 text-sm font-medium text-foreground transition hover:bg-muted"
            >
              <Icon className="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="flex-1 truncate">{item.label}</span>
              {"badge" in item && item.badge ? (
                <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                  {item.badge > 9 ? "9+" : item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {followedOrgs.length > 0 ? (
        <div>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Your organizers
          </p>
          <div className="space-y-0.5">
            {followedOrgs.map((o) => (
              <Link
                key={o.id}
                to="/o/$slug"
                params={{ slug: o.slug }}
                className="flex min-h-[44px] items-center gap-3 rounded-xl px-2.5 text-sm font-medium transition hover:bg-muted"
              >
                <Avatar className="h-8 w-8 shrink-0 rounded-lg">
                  <AvatarImage src={o.logo_url ?? undefined} className="rounded-lg object-cover" />
                  <AvatarFallback className="rounded-lg text-[10px]">{o.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {getGame(o.primary_game).shortName}
                </span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </nav>
  );
}

function TopOrganizersCard() {
  const { data: organizers = [] } = useQuery({
    queryKey: ["active_organizers_page"],
    queryFn: listActiveOrganizers,
  });
  if (!organizers.length) return null;
  return (
    <div className="w-full min-w-0 rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Top organizers</h3>
        <Link to="/organizers" className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400">
          View all
        </Link>
      </div>
      <div className="space-y-1">
        {organizers.slice(0, 5).map((o) => (
          <Link
            key={o.id}
            to="/o/$slug"
            params={{ slug: o.slug }}
            className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-1.5 transition hover:bg-muted"
          >
            <Avatar className="h-9 w-9 shrink-0 rounded-lg">
              <AvatarImage src={o.logo_url ?? undefined} className="rounded-lg object-cover" />
              <AvatarFallback className="rounded-lg text-[10px]">{o.name.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{o.name}</span>
              <span className="block text-[11px] text-muted-foreground">
                {getGame(o.primary_game).name} organizer
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </div>
  );
}
