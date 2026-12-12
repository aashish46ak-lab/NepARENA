import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, type ElementType } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useOrganizer } from "@/hooks/useOrganizer";
import { PageShell } from "@/components/PageShell";
import { cn } from "@/lib/utils";
import {
  Shield, Loader2, Trophy, Users, Settings, LayoutDashboard,
  History, Link2, ShieldCheck, Flag, MessageCircle,
  Newspaper, MoreVertical, User, ChevronDown, FileText, ExternalLink, ArrowLeft, X,
} from "lucide-react";
// Lazy: recharts (~430KB) only loads when the Overview tab is shown.
const DashboardOverview = lazy(() =>
  import("@/components/admin/DashboardOverview").then((m) => ({ default: m.DashboardOverview })),
);
import { TournamentsPanel } from "@/components/admin/TournamentsPanel";
import { UsersPanel } from "@/components/admin/UsersPanel";
import { HistoryPanel } from "@/components/admin/HistoryPanel";
import { CommunityLinksPanel } from "@/components/admin/CommunityLinksPanel";
import { OwnerModeratorsPanel } from "@/components/admin/OwnerModeratorsPanel";
import { ReportsPanel } from "@/components/admin/ReportsPanel";
import { SiteSettingsPanel } from "@/components/admin/SiteSettingsPanel";
import { MessagesInbox } from "@/components/MessagesInbox";
import { SocialFeed } from "@/components/SocialFeed";
import { FormsPanel } from "@/components/forms/FormsPanel";
import { supabase } from "@/lib/supabase";
import { dashboardIdOf, isSuperAdminEmail } from "@/lib/organizers";
import { isSlugParam, isUuidParam } from "@/lib/security";
import { getGame, listGames, parseGameKeys, type GameId } from "@/lib/games";
import { useState } from "react";

export const Route = createFileRoute("/dashboard")({
  ssr: false,
  validateSearch: (search: { t?: string }): { t: string } => ({
    t: typeof search.t === "string" ? search.t : "dashboard",
  }),
  head: () => ({
    meta: [
      { title: "Organizer Dashboard — NepARENA" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardResolver,
});

/** Path segment <-> internal section id ("overview" in URLs, "dashboard" internally). */
export function sectionToPath(id: string): string {
  return id === "dashboard" ? "overview" : id;
}
export function pathToSection(seg: string): string {
  return seg === "overview" ? "dashboard" : seg;
}
export const DASHBOARD_PATH_SECTIONS = [
  "overview", "forms", "tournaments", "players", "reports", "history",
  "feed", "messages", "team", "community", "settings",
] as const;

export function dashboardPath(slug: string, dashboardId: string, sectionId: string) {
  return `/${slug}/dashboard/${dashboardId}/${sectionToPath(sectionId)}`;
}

interface Section {
  id: string;
  label: string;
  hint: string;
  icon: ElementType;
  ownerOnly?: boolean;
}

const SECTIONS: Section[] = [
  { id: "dashboard", label: "Overview", hint: "Live tenant stats", icon: LayoutDashboard },
  { id: "forms", label: "Forms & Submissions", hint: "Build forms, verify payments", icon: FileText },
  { id: "tournaments", label: "Tournaments", hint: "Create and run events", icon: Trophy },
  { id: "players", label: "Players / Teams", hint: "Followers of this organizer", icon: Users, ownerOnly: true },
  { id: "reports", label: "Results / Reports", hint: "Match issues and proofs", icon: Flag },
  { id: "history", label: "History", hint: "Past champions", icon: History },
  { id: "feed", label: "Posts", hint: "Publish updates", icon: Newspaper },
  { id: "messages", label: "Messages", hint: "Talk to players", icon: MessageCircle },
  { id: "team", label: "Team / Roles", hint: "Staff access", icon: ShieldCheck },
  { id: "community", label: "Social Links", hint: "Vertical public links", icon: Link2 },
  { id: "settings", label: "Branding & Theme", hint: "Banner, logo, colours", icon: Settings },
];

const MOD_ALLOWED = new Set(["tournaments", "forms", "reports", "messages", "feed"]);

export function DashboardShell({
  forcedSlug,
  forcedDashboardId,
  section,
}: {
  forcedSlug?: string;
  forcedDashboardId?: string;
  section?: string;
} = {}) {
  const { user, loading, isOwner, roles } = useAuth();
  const {
    organizer: contextOrganizer,
    organizerId: contextOrganizerId,
    memberships,
    loading: orgLoading,
    setOrganizerSlug,
  } = useOrganizer();
  const router = useRouter();
  const navigate = useNavigate();
  const t = section ? pathToSection(section) : "dashboard";
  const [menuOpen, setMenuOpen] = useState(false);
  const [orgSwitcherOpen, setOrgSwitcherOpen] = useState(false);
  const [dbSetupNeeded, setDbSetupNeeded] = useState(false);
  const [dbBannerDismissed, setDbBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem("neparena-db-setup-dismissed") === "1";
    } catch {
      return false;
    }
  });

  // View-only mode detection: pre-migration databases lack payment_status.
  // The app still renders everything; only payment/waitlist features pause.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const { error } = await supabase.from("form_submissions").select("payment_status").limit(1);
      if (!cancelled && error && /payment_status|42703/i.test(`${error.code ?? ""} ${error.message}`)) {
        setDbSetupNeeded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const paramsValid =
    !forcedSlug || (isSlugParam(forcedSlug) && isUuidParam(forcedDashboardId));
  const forcedMembership = forcedSlug
    ? memberships.find((m) => m.organizer?.slug === forcedSlug)
    : undefined;
  const organizer = forcedSlug ? (forcedMembership?.organizer ?? null) : contextOrganizer;
  const organizerId = forcedSlug
    ? (forcedMembership?.organizer_id ?? null)
    : contextOrganizerId;
  const forcedMismatch =
    !!forcedSlug &&
    !orgLoading &&
    (!paramsValid ||
      !forcedMembership ||
      (dashboardIdOf(forcedMembership.organizer) !== null &&
        forcedDashboardId !== dashboardIdOf(forcedMembership.organizer) &&
        forcedDashboardId !== forcedMembership.organizer_id));

  useEffect(() => {
    if (!loading && !user) router.navigate({ to: "/auth" });
  }, [loading, user, router]);

  // URL-tamper guard: a forged :orgname/:dashboardid must never render another
  // tenant's dashboard — bounce to the caller's own canonical dashboard URL.
  useEffect(() => {
    if (!forcedSlug || loading || orgLoading || !user) return;
    if (!forcedMismatch) return;
    const own =
      memberships.find((m) => m.organizer && m.organizer.id === contextOrganizerId)?.organizer ??
      memberships.find((m) => m.organizer)?.organizer ??
      contextOrganizer;
    const ownDid = dashboardIdOf(own);
    if (own && own.slug && ownDid) {
      void navigate({
        to: "/$orgname/dashboard/$dashboardid/$section",
        params: { orgname: own.slug, dashboardid: ownDid, section: sectionToPath(t) },
        replace: true,
      } as never);
    } else {
      void router.navigate({ to: "/dashboard", search: { t: "dashboard" }, replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forcedSlug, forcedMismatch, loading, orgLoading, user]);

  // Active game (org dashboard top switcher): chosen from the organizer's
  // activated games, remembered per organizer on this device.
  const activatedGames = parseGameKeys(organizer?.games ?? organizer?.primary_game);
  const [activeGameId, setActiveGameId] = useState<GameId | null>(null);
  useEffect(() => {
    if (!organizerId) return;
    setActiveGameId((prev) => {
      if (prev && activatedGames.includes(prev)) return prev;
      try {
        const stored = localStorage.getItem(`neparena-active-game:${organizerId}`) as GameId | null;
        if (stored && activatedGames.includes(stored)) return stored;
      } catch {
        /* ignore */
      }
      return activatedGames[0] ?? null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizerId]);

  const switchGame = (gameId: GameId) => {
    setActiveGameId(gameId);
    if (organizerId) {
      try {
        localStorage.setItem(`neparena-active-game:${organizerId}`, gameId);
      } catch {
        /* ignore */
      }
    }
    if (forcedSlug && forcedDashboardId) {
      void navigate({
        to: "/$orgname/dashboard/$dashboardid/$section",
        params: { orgname: forcedSlug, dashboardid: forcedDashboardId, section: "overview" },
      } as never);
    }
  };

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ["org_messages_unread_nav", organizerId],
    enabled: !!organizerId,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { count } = await supabase
        .from("organizer_messages")
        .select("id", { count: "exact", head: true })
        .eq("organizer_id", organizerId!)
        .eq("is_from_organizer", false)
        .eq("read_by_organizer", false);
      return count ?? 0;
    },
  });

  if (loading || orgLoading) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[70vh] place-items-center">
          <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
        </div>
      </PageShell>
    );
  }

  if (!user) return null;

  if (forcedMismatch) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[70vh] place-items-center px-4 text-center">
          <div>
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">Redirecting to your dashboard…</p>
          </div>
        </div>
      </PageShell>
    );
  }

  const activeMembership = memberships.find((m) => m.organizer_id === organizerId);
  const membershipRole = activeMembership?.role;
  const isOrgOwner = isOwner || membershipRole === "owner";
  const isModeratorOnly =
    !isOrgOwner &&
    (membershipRole === "moderator" || roles.includes("moderator")) &&
    membershipRole !== "admin" &&
    !roles.includes("admin");
  const roleLabel = isOrgOwner
    ? "Owner"
    : membershipRole === "admin" || roles.includes("admin")
      ? "Admin"
      : "Moderator";

  if (!memberships.length || !organizer || !organizerId) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <Shield className="mx-auto h-10 w-10 text-brand" />
          <h1 className="mt-4 text-3xl font-bold">Organizer dashboard</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This account has no organizer workspace. Apply to run a community, or ask an
            organizer owner to add you to their team. Each organizer dashboard is fully isolated.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/become-organizer"
              className="rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-black"
            >
              Become an organizer
            </Link>
            <Link to="/" className="rounded-full border border-border px-4 py-2 text-sm text-foreground">
              Back home
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  const visible = SECTIONS.filter((s) =>
    isModeratorOnly ? MOD_ALLOWED.has(s.id) : !s.ownerOnly || isOrgOwner,
  );
  const active = visible.some((s) => s.id === t) ? t : (visible[0]?.id ?? "dashboard");
  const activeSection = visible.find((s) => s.id === active);

  return (
    <PageShell force="platform" hideChrome>
      <div className="mx-auto max-w-7xl px-3 py-4 sm:px-4 sm:py-6">
        <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card/70 px-3 py-2.5 shadow-sm sm:px-4">
          <div className="relative flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => memberships.length > 1 && setOrgSwitcherOpen((v) => !v)}
              className={cn(
                "flex min-w-0 items-center gap-3 rounded-xl text-left transition",
                memberships.length > 1 && "pr-1 hover:bg-muted active:scale-[0.99]",
              )}
            >
              {organizer.logo_url ? (
                <img
                  src={organizer.logo_url}
                  alt=""
                  className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-md ring-1 ring-border"
                />
              ) : (
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-violet-600 shadow-lg shadow-sky-500/20">
                  <Shield className="h-5 w-5 text-foreground" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="flex items-center gap-1.5 truncate text-lg font-bold tracking-tight md:text-xl">
                  <span className="truncate">{organizer.name}</span>
                  {memberships.length > 1 && (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                </h1>
                <p className="truncate text-[11px] text-muted-foreground sm:text-xs">
                  {user.email} · <span className="capitalize">{roleLabel}</span>
                </p>
              </div>
            </button>
            {orgSwitcherOpen && memberships.length > 1 && (
              <>
                <button
                  type="button"
                  className="fixed inset-0 z-40"
                  aria-label="Close"
                  onClick={() => setOrgSwitcherOpen(false)}
                />
                <div className="absolute left-0 top-14 z-50 min-w-[250px] overflow-hidden rounded-2xl border border-border bg-popover py-1.5 text-popover-foreground shadow-2xl backdrop-blur-xl">
                  <p className="px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Switch organizer
                  </p>
                  {memberships.map((m) => (
                    <button
                      key={m.organizer_id}
                      type="button"
                      onClick={() => {
                        setOrgSwitcherOpen(false);
                        if (m.organizer) void setOrganizerSlug(m.organizer.slug);
                        if (forcedSlug && m.organizer) {
                          const did = dashboardIdOf(m.organizer);
                          if (did) {
                            void navigate({
                              to: "/$orgname/dashboard/$dashboardid/$section",
                              params: { orgname: m.organizer.slug, dashboardid: did, section: sectionToPath(t) },
                            } as never);
                          }
                        }
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-muted",
                        m.organizer_id === organizerId ? "text-sky-600 dark:text-sky-300" : "text-foreground",
                      )}
                    >
                      {m.organizer?.logo_url ? (
                        <img src={m.organizer.logo_url} alt="" className="h-8 w-8 rounded-lg object-cover" />
                      ) : (
                        <div className="grid h-8 w-8 place-items-center rounded-lg bg-muted">
                          <Shield className="h-3.5 w-3.5" />
                        </div>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {m.organizer?.name ?? "Organizer"}
                      </span>
                      <span className="text-[10px] capitalize text-muted-foreground">{m.role}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-foreground transition hover:bg-muted"
                aria-label="Dashboard menu"
              >
                <MoreVertical className="h-5 w-5" />
              </button>
              {menuOpen && (
                <>
                  <button type="button" className="fixed inset-0 z-40" aria-label="Close" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 top-11 z-50 min-w-[220px] overflow-hidden rounded-2xl border border-border bg-popover py-1.5 text-popover-foreground shadow-2xl backdrop-blur-xl">
                    <Link
                      to="/members/$id"
                      params={{ id: user.id }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-muted"
                      onClick={() => setMenuOpen(false)}
                    >
                      <User className="h-4 w-4 text-sky-500" /> Personal profile
                    </Link>
                    <Link
                      to="/o/$slug"
                      params={{ slug: organizer.slug }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-muted"
                      onClick={() => setMenuOpen(false)}
                    >
                      <ExternalLink className="h-4 w-4 text-emerald-500" /> View public page
                    </Link>
                    {isSuperAdminEmail(user.email) && (
                      <Link
                        to="/platform"
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-muted"
                        onClick={() => setMenuOpen(false)}
                      >
                        <ShieldCheck className="h-4 w-4 text-violet-500" /> Platform console
                      </Link>
                    )}
                    <Link
                      to="/"
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-muted"
                      onClick={() => setMenuOpen(false)}
                    >
                      <Newspaper className="h-4 w-4 text-muted-foreground" /> Back to home
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {dbSetupNeeded && !dbBannerDismissed ? (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
            <Shield className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="flex-1 text-xs leading-relaxed text-foreground">
              <span className="font-semibold">View-only database mode:</span> migrations 60–63 are not applied on
              Supabase yet, so payment tracking, the waitlist, and dashboard IDs use safe fallbacks. Everything still
              displays and forms still work — to enable the missing pieces, run the SQL files in{" "}
              <code className="rounded bg-muted px-1">supabase-setup/</code> (order 60 → 61 → 62 → 63) in the Supabase
              SQL Editor.
            </p>
            <button
              type="button"
              aria-label="Dismiss"
              className="shrink-0 rounded-full p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
              onClick={() => {
                setDbBannerDismissed(true);
                try {
                  sessionStorage.setItem("neparena-db-setup-dismissed", "1");
                } catch {
                  /* ignore */
                }
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {activatedGames.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Active game">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Switch game:</span>
            {activatedGames.map((id) => {
              const g = getGame(id);
              const selected = activeGameId === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Switch to ${g.name}`}
                  title={`Switch to ${g.name}`}
                  onClick={() => switchGame(id)}
                  className={cn(
                    "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition",
                    selected
                      ? "border-sky-500 bg-sky-500/10 text-foreground ring-1 ring-sky-500/40"
                      : "border-border bg-card text-muted-foreground hover:border-sky-400/30 hover:text-foreground",
                  )}
                >
                  <span aria-hidden>{g.theme.iconHint}</span>
                  {g.shortName}
                </button>
              );
            })}
            {activatedGames.length < listGames().length ? (
              forcedSlug && forcedDashboardId ? (
                <Link
                  to="/$orgname/dashboard/$dashboardid/$section"
                  params={{ orgname: forcedSlug, dashboardid: forcedDashboardId, section: "settings" }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-dashed border-border px-3 text-sm font-semibold text-muted-foreground transition hover:border-sky-400/40 hover:text-foreground"
                >
                  + Request game
                </Link>
              ) : (
                <Link
                  to="/dashboard"
                  search={{ t: "settings" }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-dashed border-border px-3 text-sm font-semibold text-muted-foreground transition hover:border-sky-400/40 hover:text-foreground"
                >
                  + Request game
                </Link>
              )
            ) : null}
          </div>
        ) : null}

        {active === "dashboard" ? (
        <section aria-label="Dashboard sections" className="mb-5">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {visible.map((s) => {
              const Icon = s.icon;
              const isActive = active === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (forcedSlug && forcedDashboardId) {
                      void navigate({
                        to: "/$orgname/dashboard/$dashboardid/$section",
                        params: { orgname: forcedSlug, dashboardid: forcedDashboardId, section: sectionToPath(s.id) },
                      } as never);
                    } else {
                      void navigate({ to: "/dashboard", search: { t: s.id } } as never);
                    }
                  }}
                  className={cn(
                    "na-press group flex min-h-[94px] flex-col items-start justify-between gap-2 rounded-2xl border p-3.5 text-left transition sm:min-h-[108px]",
                    isActive
                      ? "border-sky-400/60 bg-gradient-to-br from-sky-500/15 via-card to-violet-500/10 shadow-md ring-1 ring-sky-400/40"
                      : "border-border bg-card/70 hover:border-sky-400/35 hover:bg-card",
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span
                    className={cn(
                      "grid h-9 w-9 place-items-center rounded-xl",
                      isActive
                        ? "bg-sky-500 text-white shadow-sm"
                        : "bg-muted text-muted-foreground group-hover:text-foreground",
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight sm:text-sm">
                      <span className="truncate">{s.label}</span>
                      {s.id === "messages" && unreadCount > 0 && (
                        <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 hidden text-[10px] leading-snug text-muted-foreground sm:block">
                      {s.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        ) : (
          <div className="mb-4">
            {forcedSlug && forcedDashboardId ? (
              <Link
                to="/$orgname/dashboard/$dashboardid/$section"
                params={{ orgname: forcedSlug, dashboardid: forcedDashboardId, section: "overview" }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition hover:bg-muted"
              >
                <ArrowLeft className="h-4 w-4" /> Back to dashboard
              </Link>
            ) : (
              <Link
                to="/dashboard"
                search={{ t: "dashboard" }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition hover:bg-muted"
              >
                <ArrowLeft className="h-4 w-4" /> Back to dashboard
              </Link>
            )}
          </div>
        )}

        <main className="min-w-0">
          <div className="mb-3 flex items-center gap-2">
            {activeSection && (
              <>
                <activeSection.icon className="h-4 w-4 text-sky-500" />
                <h2 className="text-base font-semibold sm:text-lg">{activeSection.label}</h2>
              </>
            )}
          </div>
          {active === "dashboard" && (
            <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-muted" aria-label="Loading overview" />}>
              <DashboardOverview organizerId={organizerId} gameId={activeGameId} />
            </Suspense>
          )}
          {active === "feed" && (
            <SocialFeed
              organizerId={organizerId}
              hideComposer={false}
              organizerMeta={{
                name: organizer.name,
                logo_url: organizer.logo_url,
                slug: organizer.slug,
              }}
            />
          )}
          {active === "messages" && <MessagesInbox mode="organizer" organizerId={organizerId} />}
          {active === "tournaments" && <TournamentsPanel organizerId={organizerId} gameId={activeGameId} />}
          {active === "forms" && (
            <FormsPanel
              organizerId={organizerId}
              orgSlug={organizer.slug}
              organizerName={organizer.name}
              organizerLogo={organizer.logo_url}
            />
          )}
          {active === "players" && isOrgOwner && <UsersPanel organizerId={organizerId} />}
          {active === "reports" && <ReportsPanel organizerId={organizerId} />}
          {active === "history" && <HistoryPanel organizerId={organizerId} />}
          {active === "community" && <CommunityLinksPanel organizerId={organizerId} />}
          {active === "team" && <OwnerModeratorsPanel organizerId={organizerId} />}
          {active === "settings" && (
            <SiteSettingsPanel organizerId={organizerId} organizerSlug={organizer.slug} />
          )}
        </main>
      </div>
    </PageShell>
  );
}

/**
 * Legacy /dashboard entry: resolve the signed-in user's verified organizer
 * (slug + dashboard_id from their memberships / organizer record) and
 * redirect to the canonical /:orgname/dashboard/:dashboardid/:section URL.
 * Accounts with no organizer workspace see the shell's "no workspace" state.
 */
function DashboardResolver() {
  const { user, loading } = useAuth();
  const { organizer, memberships, loading: orgLoading } = useOrganizer();
  const navigate = useNavigate();
  const { t } = Route.useSearch();

  useEffect(() => {
    if (!loading && !user) {
      void navigate({ to: "/auth" } as never);
    }
  }, [loading, user, navigate]);

  const target =
    organizer ?? memberships.find((m) => m.organizer)?.organizer ?? null;
  const targetDid = dashboardIdOf(target);

  useEffect(() => {
    if (loading || orgLoading || !user) return;
    if (!target || !target.slug || !targetDid) return;
    void navigate({
      to: "/$orgname/dashboard/$dashboardid/$section",
      params: {
        orgname: target.slug,
        dashboardid: targetDid,
        section: sectionToPath(
          DASHBOARD_PATH_SECTIONS.includes(sectionToPath(t) as never) ? t : "dashboard",
        ),
      },
      replace: true,
    } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, orgLoading, user, target?.slug, targetDid, t]);

  if (loading || orgLoading) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[70vh] place-items-center">
          <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
        </div>
      </PageShell>
    );
  }

  if (!user) return null;

  // No organizer workspace yet — the shell renders the explanatory empty state.
  if (!target) return <DashboardShell section={t} />;

  return (
    <PageShell force="platform" hideChrome>
      <div className="grid min-h-[70vh] place-items-center">
        <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
      </div>
    </PageShell>
  );
}
