import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { supabase, type AppNotification } from "@/lib/supabase";
import { followUser, isFollowingUser } from "@/lib/user-follows";
import { notify } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { subscribeWebPush } from "@/lib/web-push";

type NotifRow = AppNotification & {
  type?: string;
  actor_id?: string | null;
  meta?: Record<string, unknown> | null;
};

function timeAgoShort(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) return "now";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function NotificationsBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotifRow[]>([]);
  const [mutualMap, setMutualMap] = useState<Record<string, boolean>>({});
  const [followingBack, setFollowingBack] = useState<Record<string, boolean>>({});
  const [actorMap, setActorMap] = useState<Record<string, { name: string; avatar: string | null }>>({});

  const load = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(25);
    const rows = (data ?? []) as NotifRow[];
    setItems(rows);

    const allActorIds = [...new Set(rows.map((n) => n.actor_id).filter(Boolean) as string[])];
    if (allActorIds.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, username, full_name, avatar_url")
        .in("id", allActorIds);
      const amap: Record<string, { name: string; avatar: string | null }> = {};
      for (const p of (profs ?? []) as { id: string; username: string | null; full_name: string | null; avatar_url: string | null }[]) {
        amap[p.id] = {
          name: p.full_name?.trim() || p.username || "Someone",
          avatar: p.avatar_url ?? null,
        };
      }
      setActorMap(amap);
    }

    const actors = [
      ...new Set(
        rows
          .filter((n) => (n.type ?? "").toLowerCase() === "follow" && n.actor_id)
          .map((n) => n.actor_id as string),
      ),
    ];
    const fmap: Record<string, boolean> = {};
    const mmap: Record<string, boolean> = {};
    await Promise.all(
      actors.map(async (aid) => {
        const iFollow = await isFollowingUser(user.id, aid);
        const theyFollow = await isFollowingUser(aid, user.id);
        fmap[aid] = iFollow;
        mmap[aid] = iFollow && theyFollow;
      }),
    );
    setFollowingBack(fmap);
    setMutualMap(mmap);
  };

  useEffect(() => {
    void load();
    if (!user) return;
    const channel = supabase
      .channel("notif-" + user.id)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: "user_id=eq." + user.id,
        },
        (payload) => {
          void load();
          const row = payload.new as {
            title?: string;
            body?: string | null;
            link?: string | null;
          } | null;
          if (
            row?.title &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted"
          ) {
            try {
              const n = new Notification(row.title, {
                body: row.body ?? "",
                icon: "/pwa-192x192.png",
                badge: "/pwa-192x192-maskable.png",
                tag: "neparena-notif",
              });
              n.onclick = () => {
                window.focus();
                n.close();
                if (row.link) {
                  try {
                    const path = row.link.startsWith("http")
                      ? new URL(row.link).pathname + new URL(row.link).search
                      : row.link;
                    window.location.href = path;
                  } catch {
                    /* ignore */
                  }
                }
              };
            } catch {
              /* ignore */
            }
          }
        },
      )
      .subscribe();

    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().then((p) => {
        if (p === "granted") void subscribeWebPush(user.id);
      });
    } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      void subscribeWebPush(user.id);
    }

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  if (!user) return null;

  const unread = items.filter((n) => !n.read_at).length;

  const openNotif = async (n: NotifRow) => {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", n.id);
    setItems((prev) =>
      prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)),
    );
    const link = n.link;
    if (!link) return;
    try {
      const path = link.startsWith("http")
        ? new URL(link).pathname + new URL(link).search
        : link;
      const u = new URL(path, window.location.origin);
      if (u.pathname.startsWith("/messages")) {
        const c = u.searchParams.get("c") || undefined;
        const withUser = u.searchParams.get("with") || undefined;
        void navigate({ to: "/messages", search: { c, with: withUser } as never });
        return;
      }
      if (u.pathname.startsWith("/posts/")) {
        const id = u.pathname.split("/").filter(Boolean)[1];
        if (id) { void navigate({ to: "/posts/$id", params: { id } }); return; }
      }
      if (u.pathname.startsWith("/feed")) {
        void navigate({ to: "/feed", search: { post: u.searchParams.get("post") || undefined } as never });
        return;
      }
      if (u.pathname.startsWith("/members/")) {
        const id = u.pathname.split("/").filter(Boolean)[1];
        if (id) { void navigate({ to: "/members/$id", params: { id } }); return; }
      }
      if (u.pathname.startsWith("/tournaments/")) {
        const id = u.pathname.split("/").filter(Boolean)[1];
        if (id) { void navigate({ to: "/tournaments/$id", params: { id } }); return; }
      }
      if (u.pathname.startsWith("/o/")) {
        const slug = u.pathname.split("/").filter(Boolean)[1];
        if (slug) { void navigate({ to: "/o/$slug", params: { slug } }); return; }
      }
      void navigate({ to: (u.pathname + u.search) as "/" });
    } catch {
      window.location.href = link;
    }
  };

  const markAll = async () => {
    if (!user || unread === 0) return;
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .is("read_at", null);
    void load();
  };

  const followBack = async (actorId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user || !actorId) return;
    await followUser(user.id, actorId);
    setFollowingBack((m) => ({ ...m, [actorId]: true }));
    setMutualMap((m) => ({ ...m, [actorId]: true }));
    await notify({
      userId: actorId,
      title: "followed you back",
      body: "You follow each other now",
      type: "follow",
      link: `/members/${user.id}`,
      actorId: user.id,
    });
    toast.success("Followed back");
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-brand text-[10px] font-bold text-primary-foreground grid place-items-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(92vw,400px)] rounded-2xl p-0">
        <DropdownMenuLabel className="flex items-center justify-between px-4 py-3">
          <span className="text-base font-bold">Notifications</span>
          {unread > 0 && (
            <button
              type="button"
              className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
              onClick={markAll}
            >
              Mark all read
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="m-0" />
        {items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            No notifications yet
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-y-auto pb-2">
            {[
              { label: "Today", rows: items.filter((n) => new Date(n.created_at).toDateString() === new Date().toDateString()) },
              { label: "Earlier", rows: items.filter((n) => new Date(n.created_at).toDateString() !== new Date().toDateString()) },
            ]
              .filter((g) => g.rows.length > 0)
              .map((group) => (
                <div key={group.label}>
                  <p className="px-4 pb-1 pt-3 text-sm font-semibold text-foreground">{group.label}</p>
                  {group.rows.map((n) => {
                    const isFollow = (n.type ?? "").toLowerCase() === "follow";
                    const actorId = n.actor_id ?? null;
                    const actor = actorId ? actorMap[actorId] : undefined;
                    const mutual = actorId ? mutualMap[actorId] : false;
                    const iFollow = actorId ? followingBack[actorId] : false;
                    return (
                      <DropdownMenuItem
                        key={n.id}
                        className="flex cursor-pointer items-start gap-2.5 px-4 py-2 focus:bg-muted"
                        onClick={() => void openNotif(n)}
                      >
                        <Avatar className="mt-0.5 h-11 w-11 shrink-0">
                          <AvatarImage src={actor?.avatar ?? undefined} />
                          <AvatarFallback className="text-[11px]">
                            {actor ? actor.name.slice(0, 2).toUpperCase() : <Bell className="h-4 w-4" />}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] leading-snug text-foreground">
                            {actor && !n.title.startsWith(actor.name) ? (
                              <span className="font-semibold">{actor.name} </span>
                            ) : null}
                            <span className={cn(!n.read_at && "font-medium")}>
                              {isFollow && mutual ? "You follow each other" : n.title}
                            </span>
                            {n.body && !isFollow ? (
                              <span className="text-muted-foreground"> {n.body}</span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {timeAgoShort(n.created_at)}
                            {!n.read_at ? " · unread" : ""}
                          </p>
                          {isFollow && actorId && !iFollow && (
                            <button
                              type="button"
                              onClick={(e) => void followBack(actorId, e)}
                              className="mt-1.5 rounded-lg bg-sky-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-sky-400"
                            >
                              Follow Back
                            </button>
                          )}
                          {isFollow && mutual && (
                            <span className="mt-1 block text-[11px] text-emerald-600 dark:text-emerald-400">You follow each other</span>
                          )}
                          {((n.type ?? "").toLowerCase() === "message" || (n.type ?? "").toLowerCase() === "dm") && n.link && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void openNotif(n);
                              }}
                              className="mt-1.5 rounded-lg bg-sky-500/90 px-3 py-1 text-[11px] font-semibold text-white hover:bg-sky-400"
                            >
                              Reply
                            </button>
                          )}
                        </div>
                        {!n.read_at && (
                          <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" aria-label="Unread" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
