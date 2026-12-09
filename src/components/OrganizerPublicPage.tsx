/** Organizer public hub */
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { PageShell } from "@/components/PageShell";
import {
  getOrganizerBySlug, getFollowerCount, followOrganizer, unfollowOrganizer,
  isFollowing, listOrganizerTeam, DEFAULT_ORGANIZER_SLUG,
} from "@/lib/organizers";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Loader2, BadgeCheck, MessageCircle, History, Radio, Home,
  LayoutDashboard, Newspaper, Images, Calendar, FileText,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PlatformIcon } from "@/lib/platforms";
import { SocialFeed } from "@/components/SocialFeed";
import { OrganizerChat } from "@/components/OrganizerChat";
import { GalleryBlock } from "@/components/OrganizerGalleryBlock";
import {
  SquareCard, Empty, isLiveStatus, isUpcomingStatus, isHistoryStatus,
} from "@/components/OrganizerSquareCard";
import { ActiveForms } from "@/components/forms/ActiveForms";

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
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>("home");
  const [followBusy, setFollowBusy] = useState(false);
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

  const isDefault = slug === DEFAULT_ORGANIZER_SLUG;
  const { data: tournaments = [] } = useQuery({
    queryKey: ["org_public_tournaments", organizer?.id, isDefault],
    enabled: !!organizer?.id,
    queryFn: async () => {
      let q = supabase.from("tournaments").select("id,name,status,starts_at,ends_at,game,banner_url,is_published,registration_open").eq("is_published", true).order("starts_at", { ascending: false }).limit(80);
      if (!isDefault) q = q.eq("organizer_id", organizer!.id);
      const { data } = await q;
      return (data ?? []) as Tourney[];
    },
  });

  const liveAndUpcoming = useMemo(
    () => tournaments.filter((t) => isLiveStatus(t.status) || isUpcomingStatus(t.status)),
    [tournaments],
  );
  const completed = useMemo(
    () => tournaments.filter((t) => isHistoryStatus(t.status)),
    [tournaments],
  );

  const { data: communityLinks = [] } = useQuery({
    queryKey: ["org_community_links", organizer?.id],
    enabled: !!organizer?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_links")
        .select("id, platform, label, url, organizer_id")
        .eq("organizer_id", organizer!.id)
        .order("sort_order", { ascending: true })
        .limit(12);
      if (error) return [] as { id: string; platform: string; label: string | null; url: string }[];
      return (data ?? []) as { id: string; platform: string; label: string | null; url: string }[];
    },
  });

  const joinedAt = (organizer as { created_at?: string } | null)?.created_at ?? null;
  const primaryGame = (organizer as { primary_game?: string } | null)?.primary_game
    || (organizer as { game?: string } | null)?.game
    || null;

  const onNav = (id: TabId) => {
    setTab(id);
    requestAnimationFrame(() => {
      navRef.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });
  };

  const toggleFollow = async () => {
    if (!user) {
      toast.message("Sign in to follow");
      void navigate({ to: "/auth/login" });
      return;
    }
    if (!organizer) return;
    setFollowBusy(true);
    try {
      if (following) await unfollowOrganizer(organizer.id, user.id);
      else await followOrganizer(organizer.id, user.id);
      await queryClient.invalidateQueries({ queryKey: ["org_following", organizer.id, user.id] });
      await queryClient.invalidateQueries({ queryKey: ["org_followers", organizer.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update follow");
    } finally {
      setFollowBusy(false);
    }
  };

  if (isLoading) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[50vh] place-items-center">
          <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        </div>
      </PageShell>
    );
  }

  if (isError || !organizer) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="text-neutral-400">Organizer not found.</p>
          <Button asChild className="mt-4"><Link to="/organizers">Browse organizers</Link></Button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell force="platform" hideChrome>
      <div className={cn("bg-[#0a0a0a]", tab === "message" ? "flex h-[calc(100dvh-5.25rem)] max-h-[calc(100dvh-5.25rem)] flex-col overflow-hidden" : "min-h-[100dvh] pb-20")}>
        <div className={cn("sticky top-0 z-40 border-b border-white/8 bg-[#0a0a0a]/95 backdrop-blur-md", tab === "message" && "shrink-0")}>
          <div ref={navRef} className="mx-auto flex max-w-lg gap-1.5 overflow-x-auto px-2 py-2.5 sm:max-w-2xl scrollbar-none">
            {NAV.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-tab={item.id}
                  onClick={() => onNav(item.id)}
                  className={cn(
                    "inline-flex min-w-[5.75rem] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition",
                    active ? "bg-white text-black" : "bg-white/5 text-neutral-300 hover:bg-white/10",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab === "home" && (
          <div className="mx-auto max-w-lg px-3 pt-4 sm:max-w-2xl sm:px-4">
            <div className="flex items-start gap-3">
              <Avatar className="h-16 w-16 border border-white/10">
                <AvatarImage src={organizer.logo_url || undefined} alt={organizer.name} />
                <AvatarFallback>{organizer.name.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold text-white">{organizer.name}</h1>
                  {organizer.is_verified ? <BadgeCheck className="h-5 w-5 text-sky-400" /> : null}
                </div>
                <p className="text-xs text-neutral-500">@{organizer.slug}</p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-400">
                  <span><strong className="text-white">{followerCount}</strong> followers</span>
                  <span><strong className="text-white">{postCount}</strong> posts</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant={following ? "secondary" : "default"} disabled={followBusy} onClick={() => void toggleFollow()}>
                    {followBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : following ? "Following" : "Follow"}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onNav("message")}>
                    <MessageCircle className="h-4 w-4" /> Message
                  </Button>
                  {isStaff && (
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/dashboard"><LayoutDashboard className="h-4 w-4" /> Dashboard</Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className={cn(
          "mx-auto max-w-lg sm:max-w-2xl",
          tab === "message"
            ? "flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-2 sm:px-4"
            : cn("px-3 sm:px-4", tab === "home" ? "mt-4" : "mt-3"),
        )}>
          {tab === "home" && (
            <section className="space-y-3 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">About</p>
                <p className="text-sm leading-relaxed text-neutral-300">{organizer.description || "No bio yet"}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                  <Calendar className="h-3 w-3" /> Joined platform
                </p>
                <p className="text-sm font-medium text-white">
                  {joinedAt
                    ? new Date(joinedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
                    : "—"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Tournament type</p>
                <p className="text-sm font-semibold uppercase text-sky-300">
                  {primaryGame ? String(primaryGame).replace(/_/g, " ") : "Not set"}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center">
                  <p className="text-lg font-bold tabular-nums text-white">{tournaments.length}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Organized</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center">
                  <p className="text-lg font-bold tabular-nums text-rose-300">{liveAndUpcoming.length}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Live/Up</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center">
                  <p className="text-lg font-bold tabular-nums text-emerald-300">{completed.length}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Done</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center">
                  <p className="text-lg font-bold tabular-nums text-violet-200">{followerCount}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Followers</p>
                </div>
              </div>

              <ActiveForms organizerId={organizer.id} orgSlug={slug} title="Registration forms" />

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Community links</p>
                {communityLinks.length === 0 ? (
                  <p className="text-sm text-neutral-500">No social links yet — add them from the organizer dashboard</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {communityLinks.map((l) => {
                      const raw = (l.label || "").trim();
                      const looksLikeUrl =
                        !raw ||
                        /^https?:\/\//i.test(raw) ||
                        /^www\./i.test(raw) ||
                        /[/.]/.test(raw);
                      const display = looksLikeUrl
                        ? (l.platform ? String(l.platform).replace(/_/g, " ") : "Link")
                        : raw;
                      return (
                        <a
                          key={l.id}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3 transition hover:border-violet-400/40 hover:bg-white/[0.08]"
                        >
                          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.1] ring-1 ring-white/10">
                            <PlatformIcon platform={l.platform} className="h-5 w-5" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold capitalize text-white">{display}</span>
                            <span className="block truncate text-[10px] text-neutral-500">{l.platform}</span>
                          </span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === "forms" && (
            <section className="space-y-4 animate-in fade-in slide-in-from-right-4 duration-300">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                    <FileText className="h-3.5 w-3.5 text-sky-400" /> Registration forms
                  </h2>
                  <p className="mt-1 text-xs text-neutral-500">Open a form to register, or view the full list.</p>
                </div>
                <Link
                  to="/o/$slug/forms"
                  params={{ slug }}
                  className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold text-neutral-200 hover:bg-white/10"
                >
                  View full list
                </Link>
              </div>
              <ActiveForms organizerId={organizer.id} orgSlug={slug} title="Open forms" />
            </section>
          )}

          {tab === "posts" && (
            <SocialFeed
              organizerId={organizer.id}
              organizerMeta={{ name: organizer.name, logo_url: organizer.logo_url, slug: organizer.slug }}
              hideComposer={!isStaff}
              emptyLabel={`${organizer.name} is yet to post`}
            />
          )}

          {tab === "live" && (
            <section className="space-y-3 animate-in fade-in duration-300">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Radio className="h-3.5 w-3.5 text-rose-400" /> Live & Upcoming
              </h2>
              {liveAndUpcoming.length === 0 ? (
                <Empty text="No live or upcoming tournaments right now" />
              ) : (
                <div className="space-y-3">
                  {liveAndUpcoming.map((t) => (
                    <SquareCard key={t.id} t={t} variant={isLiveStatus(t.status) ? "live" : "upcoming"} />
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === "history" && (
            <section className="space-y-3 animate-in fade-in duration-300">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <History className="h-3.5 w-3.5" /> Tournament history
              </h2>
              {completed.length === 0 ? (
                <Empty text={`${organizer.name} is new — no completed tournaments yet`} />
              ) : (
                <div className="space-y-3">
                  {completed.map((t) => (
                    <SquareCard key={t.id} t={t} variant="history" />
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === "message" && (
            <div className="min-h-0 flex-1">
              <OrganizerChat organizerId={organizer.id} organizerName={organizer.name} />
            </div>
          )}

          {tab === "gallery" && (
            <section className="animate-in fade-in duration-300">
              <GalleryBlock organizerId={organizer.id} userId={user?.id} />
            </section>
          )}
        </div>
      </div>
    </PageShell>
  );
}
