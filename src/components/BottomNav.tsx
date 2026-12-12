/**
 * Mobile bottom bar + desktop side rail only (no duplicate bottom bar on desktop).
 */
import { Link, useRouterState } from "@tanstack/react-router";
import { Home, Building2, MessageCircle, Gamepad2, User } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isChatOpenStored, subscribeChatOpen } from "@/lib/chat-nav";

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
}: {
  pathname: string;
  userId?: string;
  msgUnread: number;
}) {
  const activeIndex = resolveActiveIndex(pathname);
  return (
    <div className="relative flex h-14 w-full items-stretch">
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-1 top-1 z-0 rounded-xl bg-muted transition-all duration-300 ease-out"
        style={{
          width: `calc((100% - 8px) / ${N})`,
          left: `calc(4px + ${activeIndex} * (100% - 8px) / ${N})`,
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
              "relative z-10 flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors duration-200",
              active ? "text-foreground" : "text-muted-foreground hover:text-muted-foreground",
            )}
            aria-current={active ? "page" : undefined}
          >
            <span className="relative">
              <Icon className={cn("h-5 w-5", active && "scale-105")} strokeWidth={active ? 2.4 : 2} />
              {"badge" in tab && tab.badge && msgUnread > 0 ? (
                <span className="absolute -right-2 -top-1.5 grid min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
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
  // Desktop homepage is navbar-free (its own 3-column chrome instead);
  // every other page keeps the side rail as before.
  if (pathname === "/") return null;
  const activeIndex = resolveActiveIndex(pathname);
  return (
    <aside className="pointer-events-none fixed bottom-0 right-0 top-0 z-40 hidden w-20 flex-col items-center justify-center py-6 lg:flex">
      <div className="pointer-events-auto flex flex-col gap-1.5 rounded-2xl border border-border bg-card/90 p-2 shadow-xl backdrop-blur-md">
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
                "relative flex w-full flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 transition-colors duration-200",
                active
                  ? "bg-muted text-foreground ring-1 ring-border"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="relative">
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 2} />
                {"badge" in tab && tab.badge && msgUnread > 0 ? (
                  <span className="absolute -right-1.5 -top-1.5 grid min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                    {msgUnread > 9 ? "9+" : msgUnread}
                  </span>
                ) : null}
              </span>
              <span className="max-w-[3.5rem] truncate text-center text-[10px] font-semibold leading-tight">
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
  const [chatOpen, setChatOpen] = useState<boolean>(() => isChatOpenStored());
  const useIsland = pathname.startsWith("/o/");

  useEffect(() => subscribeChatOpen(setChatOpen), []);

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
  // Hide the bottom bar only while a specific conversation is open,
  // so it never covers the message composer. The inbox list keeps it.
  if (pathname.startsWith("/messages") && chatOpen) return null;
  if (pathname.startsWith("/dashboard") || pathname.startsWith("/platform")) return null;
  if (pathname.startsWith("/admin/tournaments")) return null;
  if (pathname.startsWith("/vote/")) return null;
  if (/^\/[^/]+\/forms\//.test(pathname)) return null;
  if (pathname.startsWith("/games/") && pathname !== "/games/" && pathname !== "/games") return null;

  if (useIsland) {
    return (
      <>
        <SideNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} />
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] lg:hidden">
          <div className="pointer-events-auto relative z-50 pt-10">
            {!islandOpen ? (
              <button
                type="button"
                onClick={() => setIslandOpen(true)}
                className="grid h-12 w-12 place-items-center rounded-full border border-border bg-card/90 shadow-lg backdrop-blur-md"
                aria-label="Open navigation"
              >
                <span className="flex gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/85" />
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/55" />
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/30" />
                </span>
              </button>
            ) : (
              <div className="w-[min(100vw-1.5rem,22rem)] overflow-hidden rounded-2xl border border-border bg-card/95 shadow-lg backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Navigate</span>
                  <button type="button" className="text-xs text-muted-foreground" onClick={() => setIslandOpen(false)}>Close</button>
                </div>
                <SimpleNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} />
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
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] lg:hidden"
        aria-label="Main"
        data-onboard="bottom-nav"
      >
        <div className="pointer-events-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card/90 shadow-lg backdrop-blur-md">
          <SimpleNavBar pathname={pathname} userId={user?.id} msgUnread={msgUnread} />
        </div>
      </nav>
    </>
  );
}
