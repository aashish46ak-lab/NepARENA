/**
 * Bottom nav — mobile island + large desktop bottom bar and side rail.
 */
import { Link, useRouterState } from "@tanstack/react-router";
import { Home, Building2, MessageCircle, Gamepad2, User } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const TABS = [
  { to: "/" as const, label: "Home", icon: Home, match: (p: string) => p === "/" },
  {
    to: "/organizers" as const,
    label: "Organizers",
    icon: Building2,
    match: (p: string) => p.startsWith("/organizers") || p.startsWith("/become-organizer"),
  },
  {
    to: "/messages" as const,
    label: "Messages",
    icon: MessageCircle,
    match: (p: string) => p.startsWith("/messages"),
    badge: true,
  },
  {
    to: "/games" as const,
    label: "Games",
    icon: Gamepad2,
    match: (p: string) => p === "/games" || p === "/games/",
  },
  {
    to: "/profile" as const,
    label: "Profile",
    icon: User,
    match: (p: string) => p === "/profile" || p.startsWith("/members/"),
  },
] as const;

const N = TABS.length;

function resolveActiveIndex(pathname: string): number {
  const idx = TABS.findIndex((t) => t.match(pathname));
  return idx >= 0 ? idx : 0;
}

function SimpleNavBar({
  pathname,
  userId,
  msgUnread,
  size = "md",
}: {
  pathname: string;
  userId?: string;
  msgUnread: number;
  size?: "sm" | "md" | "lg";
}) {
  const activeIndex = resolveActiveIndex(pathname);
  const h = size === "lg" ? "h-[4.75rem]" : size === "md" ? "h-16" : "h-14";
  const icon = size === "lg" ? "h-7 w-7" : size === "md" ? "h-6 w-6" : "h-5 w-5";
  const text = size === "lg" ? "text-xs" : size === "md" ? "text-[11px]" : "text-[10px]";
  return (
    <div className={cn("relative flex w-full items-stretch", h)}>
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-1.5 top-1.5 z-0 rounded-xl bg-white/12 transition-all duration-300 ease-out"
        style={{
          width: `calc((100% - 12px) / ${N})`,
          left: `calc(6px + ${activeIndex} * (100% - 12px) / ${N})`,
        }}
      />
      {TABS.map((tab, i) => {
        const active = i === activeIndex;
        const Icon = tab.icon;
        const href =
          tab.to === "/profile" && userId
            ? { to: "/members/$id" as const, params: { id: userId } }
            : { to: tab.to };
        return (
          <Link
            key={tab.label}
            {...href}
            className={cn(
              "relative z-10 flex flex-1 flex-col items-center justify-center gap-1 font-semibold transition-colors duration-200",
              text,
              active ? "text-white" : "text-neutral-400 hover:text-neutral-200",
            )}
            aria-current={active ? "page" : undefined}
          >
            <span className="relative">
              <Icon className={cn(icon, active && "scale-110")} strokeWidth={active ? 2.5 : 2} />
              {"badge" in tab && tab.badge && msgUnread > 0 ? (
                <span className="absolute -right-2.5 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                  {msgUnread > 9 ? "9+" : msgUnread}
                </span>
              ) : null}
            </span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </div>
  );
}

function SideNavBar({
  pathname,
  userId,
  msgUnread,
}: {
  pathname: string;
  userId?: string;
  msgUnread: number;
}) {
  const activeIndex = resolveActiveIndex(pathname);
  return (
    <aside className="pointer-events-none fixed bottom-0 left-0 top-0 z-40 hidden w-24 flex-col items-center justify-center py-6 xl:w-28 lg:flex">
      <div className="pointer-events-auto flex flex-col gap-2 rounded-3xl border border-white/15 bg-black/80 p-3 shadow-2xl shadow-black/50 backdrop-blur-xl">
        {TABS.map((tab, i) => {
          const active = i === activeIndex;
          const Icon = tab.icon;
          const href =
            tab.to === "/profile" && userId
              ? { to: "/members/$id" as const, params: { id: userId } }
              : { to: tab.to };
          return (
            <Link
              key={tab.label}
              {...href}
              title={tab.label}
              className={cn(
                "relative flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl px-2.5 py-3 transition-colors duration-200",
                active
                  ? "bg-white/15 text-white ring-1 ring-white/25"
                  : "text-neutral-400 hover:bg-white/10 hover:text-white",
              )}
            >
              <span className="relative">
                <Icon className="h-7 w-7 xl:h-8 xl:w-8" strokeWidth={active ? 2.5 : 2} />
                {"badge" in tab && tab.badge && msgUnread > 0 ? (
                  <span className="absolute -right-2 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {msgUnread > 9 ? "9+" : msgUnread}
                  </span>
                ) : null}
              </span>
              <span className="max-w-[5rem] truncate text-center text-[11px] font-semibold leading-tight xl:text-xs">
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </aside>
  );
}

export function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useAuth();
  const [msgUnread, setMsgUnread] = useState(0);
  const [islandOpen, setIslandOpen] = useState(false);
  const useIsland = pathname.startsWith("/o/");

  useEffect(() => {
    if (!user?.id) {
      setMsgUnread(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.from("dm_threads").select("id, unread_count").eq("user_id", user.id);
        const total = (data ?? []).reduce(
          (acc: number, r: { unread_count?: number | null }) => acc + (Number(r.unread_count) || 0),
          0,
        );
        if (!cancelled) setMsgUnread(total);
      } catch {
        if (!cancelled) setMsgUnread(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pathname, user?.id]);

  if (pathname.startsWith("/auth") || pathname.startsWith("/reset-password")) return null;
  if (pathname.startsWith("/dashboard") || pathname.startsWith("/platform")) return null;
  if (pathname.startsWith("/admin/tournaments")) return null;
  if (pathname.startsWith("/vote/")) return null;
  if (/^\/[^/]+\/forms\//.test(pathname)) return null;
  if (pathname.startsWith("/games/") && pathname !== "/games/" && pathname !== "/games") return null;

  if (useIsland) {
    return (
      <>
        <SideNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} />
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden">
          <div className="pointer-events-auto relative z-50 pt-10">
            {!islandOpen ? (
              <button
                type="button"
                onClick={() => setIslandOpen(true)}
                className="grid h-14 w-14 place-items-center rounded-full border border-white/15 bg-black/85 shadow-xl backdrop-blur-md"
                aria-label="Open navigation"
              >
                <span className="flex gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-white/90" />
                  <span className="h-2 w-2 rounded-full bg-white/60" />
                  <span className="h-2 w-2 rounded-full bg-white/35" />
                </span>
              </button>
            ) : (
              <div className="w-[min(100vw-1.5rem,24rem)] overflow-hidden rounded-2xl border border-white/10 bg-black/90 shadow-lg backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Navigate</span>
                  <button type="button" className="text-xs text-neutral-400" onClick={() => setIslandOpen(false)}>Close</button>
                </div>
                <SimpleNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} size="md" />
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <SideNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} />
      <nav
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden"
        aria-label="Main"
        data-onboard="bottom-nav"
      >
        <div className="pointer-events-auto w-full max-w-lg overflow-hidden rounded-2xl border border-white/12 bg-black/85 shadow-2xl backdrop-blur-xl">
          <SimpleNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} size="md" />
        </div>
      </nav>
      <nav
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 hidden justify-center px-6 pb-5 lg:flex"
        aria-label="Main desktop"
      >
        <div className="pointer-events-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 bg-black/90 shadow-2xl shadow-black/60 backdrop-blur-xl">
          <SimpleNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} size="lg" />
        </div>
      </nav>
    </>
  );
}
