/** Organizer public hub */
import { Link, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { PageShell } from "@/components/PageShell";
import {
  getOrganizerBySlug, getFollowerCount, followOrganizer, unfollowOrganizer,
  isFollowing, listOrganizerTeam, dashboardIdOf,
} from "@/lib/organizers";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Loader2, BadgeCheck, MessageCircle, History, Radio, Home,
  Newspaper, Images, FileText, MoreHorizontal, Share2, Copy,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { SocialFeed } from "@/components/SocialFeed";
import { OrganizerChat } from "@/components/OrganizerChat";
import { GalleryBlock } from "@/components/OrganizerGalleryBlock";
import {
  SquareCard, Empty, isLiveStatus, isUpcomingStatus, isHistoryStatus,
} from "@/components/OrganizerSquareCard";
import { ActiveForms } from "@/components/forms/ActiveForms";
import { PlatformIcon } from "@/lib/platforms";

type TabId = "home" | "forms" | "posts" | "live" | "history" | "message" | "gallery";
type Tourney = {
  id: string; name: string; status: string; starts_at: string | null;
  ends_at: string | null; game?: string | null; banner_url?: string | null; is_published?: boolean; registration_open?: boolean;
};

const NAV: { id: TabId; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "forms", label: "Forms", icon: FileText },
  { id: "posts", label: "Posts", icon: Newspaper },
  { id: "live", label: "Live", icon: Radio },
  { id: "history", label: "History", icon: History },
  { id: "message", label: "Message", icon: MessageCircle },
  { id: "gallery", label: "Gallery", icon: Images },
];

export function OrganizerPublicPage() {
  const { slug } = useParams({ from: "/o/$slug" });
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>("home");
  const [followBusy, setFollowBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  const { data: organizer, isLoading, isError } = useQuery({
    queryKey: ["organizer", slug],
    queryFn: () => getOrganizerBySlug(slug),
    enabled: !!slug,
  });

  const { data: followerCount = 0 } = useQuery({
    queryKey: ["org_followers", organizer?.id],
    queryFn: () => getFollowerCount(organizer!.id),
    enabled: !!organizer?.id,
  });
  const { data: following = false } = useQuery({
    queryKey: ["org_following", organizer?.id, user?.id],
    queryFn: () => isFollowing(organizer!.id, user!.id),
    enabled: !!organizer?.id && !!user?.id,
  });
  const { data: team = [] } = useQuery({
    queryKey: ["org_team", organizer?.id],
    queryFn: () => listOrganizerTeam(organizer!.id),
    enabled: !!organizer?.id,
  });
  const { data: communityLinks = [] } = useQuery({
    queryKey: ["org_community_links", organizer?.id],
    enabled: !!organizer?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("community_links")
        .select("id, platform, label, url, sort_order")
        .eq("organizer_id", organizer!.id)
        .order("sort_order", { ascending: true });
      return data ?? [];
    },
  });
  const { data: postCount = 0 } = useQuery({
    queryKey: ["org_post_count", organizer?.id],
    enabled: !!organizer?.id,
    queryFn: async () => {
      const { count } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("organizer_id", organizer!.id);
      return count ?? 0;
    },
  });
  const { data: isStaff = false } = useQuery({
    queryKey: ["org_staff", organizer?.id, user?.id],
    enabled: !!organizer?.id && !!user?.id,
    queryFn: async () => {
      const { data } = await supabase.from("organizer_members").select("role").eq("organizer_id", organizer!.id).eq("user_id", user!.id).maybeSingle();
      if (data) return true;
      const owner = (organizer as { owner_id?: string; owner_user_id?: string } | null)?.owner_id
        || (organizer as { owner_user_id?: string } | null)?.owner_user_id;
      return owner === user!.id;
    },
  });
  const { data: tournaments = [] } = useQuery({
    queryKey: ["org_tournaments", organizer?.id],
    enabled: !!organizer?.id,
    queryFn: async () => {
      let q = supabase.from("tournaments").select("id,name,status,starts_at,ends_at,game,banner_url,is_published,registration_open").eq("is_published", true).order("starts_at", { ascending: false }).limit(80);
      if (organizer?.id) q = q.eq("organizer_id", organizer.id);
      const { data } = await q;
      return (data ?? []) as Tourney[];
    },
  });

  const liveAndUpcoming = useMemo(() => tournaments.filter((t) => isLiveStatus(t.status) || isUpcomingStatus(t.status)), [tournaments]);
  const completed = useMemo(() => tournaments.filter((t) => isHistoryStatus(t.status)), [tournaments]);

  if (isLoading) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[50vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin text-sky-500" /></div>
      </PageShell>
    );
  }
  if (isError || !organizer) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="mx-auto max-w-lg px-4 py-20 text-center text-muted-foreground">Organizer not found.</div>
      </PageShell>
    );
  }

  const pageUrl = typeof window !== "undefined" ? window.location.href : `https://neparena.xyz/o/${slug}`;

  return (
    <PageShell force="platform" hideChrome>
      <div className={cn("bg-background", tab === "message" ? "flex h-[calc(100dvh-5.25rem)] flex-col overflow-hidden" : "min-h-[100dvh] pb-8")}>
        <div className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-md">
          <div ref={navRef} className="mx-auto flex max-w-lg gap-1 overflow-x-auto px-2 py-2 sm:max-w-2xl scrollbar-none">
            {NAV.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button key={item.id} type="button" onClick={() => setTab(item.id)}
                  className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition",
                    active ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:bg-muted")}>
                  <Icon className="h-3.5 w-3.5" />{item.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab !== "message" && organizer.banner_url ? (
          <div className="mx-auto max-w-lg px-3 sm:max-w-2xl sm:px-4">
            <div className="relative aspect-[3/1] w-full overflow-hidden bg-muted sm:rounded-b-2xl">
              <img src={organizer.banner_url} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
            </div>
          </div>
        ) : null}

        {tab === "home" && (
          <div className="mx-auto max-w-lg px-3 pt-4 sm:max-w-2xl sm:px-4">
            <div className="flex items-start gap-3">
              <Avatar className="h-16 w-16 border border-border">
                <AvatarImage src={organizer.logo_url || undefined} alt={organizer.name} />
                <AvatarFallback>{organizer.name.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold text-foreground">{organizer.name}</h1>
                  {organizer.is_verified ? <BadgeCheck className="h-5 w-5 text-sky-600 dark:text-sky-400" /> : null}
                </div>
                <p className="text-xs text-muted-foreground">@{organizer.slug}</p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
                  <Link
                    to="/org-followers/$id"
                    params={{ id: organizer.id }}
                    className="rounded-md px-1 py-0.5 hover:bg-muted hover:text-foreground"
                  >
                    <strong className="text-foreground">{followerCount}</strong> followers
                  </Link>
                  <button
                    type="button"
                    onClick={() => setTab("posts")}
                    className="rounded-md px-1 py-0.5 hover:bg-muted hover:text-foreground"
                  >
                    <strong className="text-foreground">{postCount}</strong> posts
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant={following ? "secondary" : "default"} disabled={followBusy || !user}
                    onClick={() => void (async () => {
                      if (!user) return toast.error("Sign in to follow");
                      setFollowBusy(true);
                      try {
                        if (following) await unfollowOrganizer(organizer.id, user.id);
                        else await followOrganizer(organizer.id, user.id);
                        void queryClient.invalidateQueries({ queryKey: ["org_following", organizer.id] });
                        void queryClient.invalidateQueries({ queryKey: ["org_followers", organizer.id] });
                      } catch { toast.error("Could not update follow"); }
                      finally { setFollowBusy(false); }
                    })()}>
                    {following ? "Following" : "Follow"}
                  </Button>
                  {!isStaff && (
                    <OrganizerChat
                      organizerId={organizer.id}
                      organizerName={organizer.name}
                      organizerLogo={organizer.logo_url}
                      mode="button"
                    />
                  )}
                  {isStaff && (
                    <Button size="sm" variant="secondary" asChild>
                      <Link
                        to="/$orgname/dashboard/$dashboardid/$section"
                        params={{
                          orgname: organizer.slug,
                          dashboardid: dashboardIdOf(organizer) ?? organizer.id,
                          section: "overview",
                        }}
                      >
                        Dashboard
                      </Link>
                    </Button>
                  )}
                  <div className="relative ml-auto">
                    <button
                      type="button"
                      className="grid h-9 w-9 place-items-center rounded-full border border-border bg-muted text-foreground hover:bg-muted"
                      onClick={() => setMenuOpen((v) => !v)}
                      aria-label="More options"
                    >
                      <MoreHorizontal className="h-5 w-5" />
                    </button>
                    {menuOpen && (
                      <div className="absolute right-0 z-50 mt-2 w-48 overflow-hidden rounded-xl border border-border bg-popover py-1 shadow-xl">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-foreground hover:bg-muted"
                          onClick={async () => {
                            setMenuOpen(false);
                            try {
                              if (navigator.share) await navigator.share({ title: organizer.name, url: pageUrl });
                              else { await navigator.clipboard.writeText(pageUrl); toast.success("Link copied"); }
                            } catch { /* cancel */ }
                          }}
                        >
                          <Share2 className="h-4 w-4 text-muted-foreground" /> Share page
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-foreground hover:bg-muted"
                          onClick={async () => {
                            setMenuOpen(false);
                            try { await navigator.clipboard.writeText(pageUrl); toast.success("Link copied"); }
                            catch { toast.message(pageUrl); }
                          }}
                        >
                          <Copy className="h-4 w-4 text-muted-foreground" /> Copy link
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <ActiveForms organizerId={organizer.id} orgSlug={slug} title="Registration forms" />
            </div>

            {(organizer.description || (organizer as { about?: string }).about) && (
              <div className="mt-4 rounded-2xl border border-border bg-card p-4">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">About</p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {(organizer as { about?: string }).about || organizer.description}
                </p>
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-2xl border border-border bg-card px-3 py-3 text-center">
                <p className="text-lg font-bold tabular-nums text-foreground">{tournaments.length}</p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Organized</p>
              </div>
              <div className="rounded-2xl border border-border bg-card px-3 py-3 text-center">
                <p className="text-lg font-bold tabular-nums text-rose-600 dark:text-rose-300">{liveAndUpcoming.length}</p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Live/Up</p>
              </div>
              <div className="rounded-2xl border border-border bg-card px-3 py-3 text-center">
                <p className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-300">{completed.length}</p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Done</p>
              </div>
              <Link
                to="/org-followers/$id"
                params={{ id: organizer.id }}
                className="rounded-2xl border border-border bg-card px-3 py-3 text-center transition hover:border-violet-400/40"
              >
                <p className="text-lg font-bold tabular-nums text-violet-600 dark:text-violet-300">{followerCount}</p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Followers</p>
              </Link>
            </div>

            {team.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Admins & mods</p>
                <div className="flex flex-wrap gap-2">
                  {team.map((m: { user_id: string; role?: string; full_name?: string | null; username?: string | null; avatar_url?: string | null }) => {
                    const name = m.full_name || m.username || "Staff";
                    return (
                      <Link
                        key={m.user_id}
                        to="/members/$id"
                        params={{ id: m.user_id }}
                        className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-3 transition hover:bg-muted"
                      >
                        <Avatar className="h-7 w-7">
                          <AvatarImage src={m.avatar_url || undefined} />
                          <AvatarFallback className="text-[9px]">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">{name}</p>
                          <p className="text-[10px] capitalize text-muted-foreground">{m.role || "staff"}</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {communityLinks.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Community links</p>
                {communityLinks.map((link: { id: string; platform?: string | null; label?: string | null; url: string }) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 transition hover:border-border"
                  >
                    <PlatformIcon platform={link.platform || link.label} className="h-6 w-6 shrink-0" />
                    <p className="min-w-0 truncate text-sm font-medium text-foreground">{link.label || link.platform || "Link"}</p>
                  </a>
                ))}
              </div>
            )}

            <footer className="mt-8 border-t border-border py-6 text-center text-[11px] text-muted-foreground">
              <p className="font-medium text-muted-foreground">{organizer.name}</p>
              <p className="mt-2">Powered by NepARENA</p>
            </footer>
          </div>
        )}

        <div className={cn("mx-auto max-w-lg px-3 sm:max-w-2xl sm:px-4", tab === "home" ? "mt-4" : "mt-3", tab === "message" && "flex min-h-0 flex-1 flex-col")}>
          {tab === "forms" && (
            <section className="space-y-4">
              <ActiveForms organizerId={organizer.id} orgSlug={slug} title="Open forms" />
            </section>
          )}
          {tab === "posts" && <SocialFeed organizerId={organizer.id} organizerMeta={{ name: organizer.name, logo_url: organizer.logo_url, slug: organizer.slug }} hideComposer={!isStaff} emptyLabel={`${organizer.name} is yet to post`} />}
          {tab === "live" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {liveAndUpcoming.length === 0 ? <Empty text="No live or upcoming cups" /> : liveAndUpcoming.map((tourney) => (
                <SquareCard key={tourney.id} t={tourney} variant={isLiveStatus(tourney.status) ? "live" : "upcoming"} orgLogo={organizer.logo_url} />
              ))}
            </div>
          )}
          {tab === "history" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {completed.length === 0 ? <Empty text="No past events yet" /> : completed.map((tourney) => (
                <SquareCard key={tourney.id} t={tourney} variant="history" orgLogo={organizer.logo_url} />
              ))}
            </div>
          )}
          {tab === "message" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <OrganizerChat organizerId={organizer.id} organizerName={organizer.name} organizerLogo={organizer.logo_url} mode="panel" />
            </div>
          )}
          {tab === "gallery" && <GalleryBlock organizerId={organizer.id} />}
        </div>
      </div>
    </PageShell>
  );
}
