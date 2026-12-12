import { createFileRoute } from "@tanstack/react-router";
import { buildSeoHead } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { OrganizerSubnav } from "@/components/OrganizerSubnav";
import { useHallOfFame } from "@/hooks/useContent";
import { Award } from "lucide-react";
import { SmartImage } from "@/components/SmartImage";
import { HistoryListSkeleton } from "@/components/PageSkeletons";

export const Route = createFileRoute("/hall-of-fame")({
  head: () => ({
    ...buildSeoHead({
      title: "Hall of Fame",
      description: "Legendary players and champions on NepARENA.",
      path: "/hall-of-fame",
    }),
  }),
  component: () => {
    const { data: list = [], isLoading } = useHallOfFame();
    return (
      <PageShell force="organizer" hideChrome>
        <OrganizerSubnav title="Hall of Fame" />
        <div className="mx-auto max-w-3xl px-4 pb-24 pt-2">
          <h1 className="text-2xl font-bold text-foreground">Hall of Fame</h1>
          <p className="mt-1 text-sm text-muted-foreground">Champions and legends.</p>
          {isLoading && <HistoryListSkeleton />}
          {!isLoading && list.length === 0 && (
            <div className="mt-8 rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No entries yet.
            </div>
          )}
          <div className="mt-6 space-y-3">
            {list.map((h: any) => (
              <div
                key={h.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-muted p-3"
              >
                <div className="grid h-12 w-12 place-items-center overflow-hidden rounded-lg bg-muted">
                  {h.photo_url ? (
                    <SmartImage src={h.photo_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Award className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-foreground">{h.player_name || "Player"}</p>
                  <p className="text-xs text-muted-foreground">
                    {[h.achievement, h.tournament, h.year].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </PageShell>
    );
  },
});
