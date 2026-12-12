/**
 * Top bar — compact on phone, roomier on tablet/desktop.
 */
import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { MessageCircle, Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { NotificationsBell } from "@/components/NotificationsBell";
import { InstallTopButton } from "@/components/InstallFAB";
import { PLATFORM_NAME } from "@/lib/organizers";
import { cn } from "@/lib/utils";
import { CreatePostModal } from "@/components/CreatePostModal";

type Props = {
  onCreatePost?: () => void;
  className?: string;
  showLogo?: boolean;
  pageTitle?: string;
};

export function PlatformTopBar({ onCreatePost, className, showLogo, pageTitle }: Props) {
  const { user } = useAuth();
  const [postModalOpen, setPostModalOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = pathname === "/" || pathname === "";
  const { data: msgUnread = 0 } = useQuery({
    queryKey: ["topbar_unread", user?.id, pathname],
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
  const displayLogo = showLogo ?? isHome;
  const showActions = isHome;

  const openCreate = () => {
    if (onCreatePost) onCreatePost();
    else setPostModalOpen(true);
  };

  return (
    <>
      <header
        className={cn(
          "sticky top-0 z-40 border-b border-border/80 bg-background/90 text-foreground backdrop-blur-xl",
          className,
        )}
      >
        <div className="mx-auto flex h-12 max-w-md items-center justify-between px-3 sm:h-14 sm:max-w-2xl sm:px-4 md:max-w-3xl lg:max-w-5xl lg:px-6">
          <div className="relative flex min-w-[2.75rem] items-center justify-start gap-1">
            {showActions && user ? (
              <button
                type="button"
                onClick={openCreate}
                className="grid h-9 w-9 place-items-center rounded-full text-foreground/80 transition hover:bg-muted active:scale-95 sm:h-10 sm:w-10"
                aria-label="Create post"
                data-onboard="create-post"
                data-tour="create-btn"
              >
                <Plus className="h-6 w-6" strokeWidth={1.75} />
              </button>
            ) : (
              <span className="w-9" />
            )}
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            {displayLogo ? (
              <>
                <Link to="/" className="flex items-center gap-2">
                  <img
                    src="/neparena-logo-ui.png"
                    alt=""
                    className="h-8 w-8 rounded-xl object-contain shadow-sm ring-1 ring-border sm:h-9 sm:w-9"
                    onError={(e) => {
                      e.currentTarget.src = "/pwa-192x192.png";
                    }}
                  />
                  <span className="text-[16px] font-bold tracking-tight text-foreground sm:text-lg">
                    {PLATFORM_NAME}
                  </span>
                </Link>
                <InstallTopButton />
              </>
            ) : pageTitle ? (
              <h1 className="truncate text-[15px] font-semibold text-foreground sm:text-base">
                {pageTitle}
              </h1>
            ) : null}
          </div>

          <div className="flex min-w-[2.75rem] items-center justify-end gap-1">
            {user ? (
              <Link
                to="/messages"
                aria-label={msgUnread > 0 ? `Messages, ${msgUnread} unread` : "Messages"}
                className="relative grid h-10 w-10 place-items-center rounded-full text-foreground/80 transition hover:bg-muted active:scale-95"
              >
                <MessageCircle className="h-5 w-5" />
                {msgUnread > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-background">
                    {msgUnread > 99 ? "99+" : msgUnread}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {showActions && user ? (
              <span data-onboard="notifications" className="inline-flex">
                <NotificationsBell />
              </span>
            ) : null}
          </div>
        </div>
      </header>
      {!onCreatePost && showActions && (
        <CreatePostModal open={postModalOpen} onOpenChange={setPostModalOpen} />
      )}
    </>
  );
}
