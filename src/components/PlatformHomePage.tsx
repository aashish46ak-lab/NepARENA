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

const shell =
  "mx-auto w-full max-w-md px-3 sm:max-w-2xl sm:px-4 md:max-w-3xl lg:max-w-5xl lg:px-6";

export function PlatformHomePage() {
  const { user } = useAuth();
  const [postOpen, setPostOpen] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [feedMode, setFeedMode] = useState<"for_you" | "following">("for_you");

  return (
    <PageShell force="platform" hideChrome>
      <PlatformTopBar showLogo onCreatePost={user ? () => setPostOpen(true) : undefined} />
      {user && <StreakAssistant />}

      <div className="sticky top-0 z-30 border-b border-white/8 bg-[#0a0a0a]/90 py-2.5 backdrop-blur-xl sm:py-3">
        <div className={shell}>
          <GlobalSearchBar />
        </div>
      </div>

      <div className={cn(shell, "pb-8 pt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8 lg:pt-5")}>
        <div className="min-w-0">
          {user && (
            <div className="mb-3">
              <StoriesRow />
            </div>
          )}

          <div className="lg:hidden" data-onboard="tournament-strip">
            <HomeTournamentStrip />
          </div>

          {user && <PendingMatchesPanel />}

          <ActiveForms title="Open registrations" compact />

          <section className="border-b border-white/5 lg:border-0" data-onboard="feed">
            <div className="pb-4 pt-4 lg:pt-0">
              <div className="mb-3 flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-semibold text-white sm:text-base">Feed</h2>
                <Link to="/feed" className="ml-auto text-xs font-medium text-sky-400 hover:underline sm:text-sm">
                  Open full feed
                </Link>
              </div>

              <div className="mb-4 flex gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1">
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
                      feedMode === id ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <SocialFeed key={`${feedMode}-${feedKey}`} mode={feedMode} />
            </div>
          </section>
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4">
            <HomeTournamentStrip />
          </div>
        </aside>
      </div>

      {user && (
        <CreatePostModal open={postOpen} onClose={() => setPostOpen(false)} onPosted={() => setFeedKey((k) => k + 1)} />
      )}
    </PageShell>
  );
}
