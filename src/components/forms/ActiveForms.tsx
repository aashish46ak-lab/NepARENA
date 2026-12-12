import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, List, MessageCircle, Search } from "lucide-react";
import { listForms } from "@/lib/forms";
import { absoluteUrl, formShareText, whatsappShareUrl } from "@/lib/share";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function ActiveForms({
  organizerId,
  orgSlug,
  title = "Open registrations",
  compact = false,
  layout = "list",
  searchable = false,
}: {
  organizerId?: string;
  orgSlug?: string;
  title?: string;
  compact?: boolean;
  /** grid2 = 2-col side-by-side cards (homepage); list = stacked rows. */
  layout?: "list" | "grid2";
  /** Show a search box (title / tournament / organizer) + View all toggle. */
  searchable?: boolean;
}) {
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);
  const { data, isPending, isError } = useQuery({
    queryKey: ["active_forms", organizerId],
    queryFn: () => listForms(organizerId),
  });

  const allForms = data ?? [];
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return allForms;
    return allForms.filter((f) =>
      `${f.title} ${f.event_name ?? ""} ${f.organizer?.name ?? ""} ${f.description ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [allForms, q]);
  const forms = searchable
    ? showAll
      ? filtered
      : filtered.slice(0, 2)
    : compact
      ? allForms.slice(0, 3)
      : allForms;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        {searchable && allForms.length > 0 ? (
          <div className="relative ml-auto w-full max-w-[220px] flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search forms or organizers…"
              className="h-10 rounded-full border-border bg-muted pl-9 text-sm"
              aria-label="Search open forms"
            />
          </div>
        ) : null}
        {searchable && filtered.length > 2 ? (
          <Button type="button" size="sm" variant="ghost" className="min-h-[40px] text-sky-600 hover:text-sky-500 dark:text-sky-400" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Show less" : "View all"}
          </Button>
        ) : null}
      </div>
      {isPending ? (
        <Skeleton className="h-28 w-full rounded-2xl" />
      ) : isError ? (
        <p className="rounded-2xl border border-border px-4 py-6 text-center text-sm text-muted-foreground">
          Forms could not be loaded.
        </p>
      ) : forms.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {searchable && q.trim() ? "No forms match your search." : "No open forms right now."}
        </p>
      ) : (
        <div className={cn(layout === "grid2" ? "grid items-start gap-2.5 sm:grid-cols-2" : "space-y-3")}>
          {forms.map((f) => {
            const fee = Number(f.registration_fee || 0);
            const slug = (f.organizer?.slug || orgSlug || "").trim();
            const href = slug ? `/${slug}/forms/${f.id}` : null;
            return (
              <article
                key={f.id}
                className={cn(
                  "w-full min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition hover:border-sky-400/40",
                )}
              >
                {href ? (
                  <a href={href} className={cn("group block", layout === "grid2" ? "p-3" : "p-4")}>
                    {f.cover_image ? (
                      <div className={cn("mb-2 w-full overflow-hidden rounded-xl bg-muted", layout === "grid2" ? "h-20" : "h-28")}>
                        <img
                          src={f.cover_image}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                    ) : null}
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-snug text-card-foreground group-hover:text-sky-600 dark:group-hover:text-sky-300">
                        {f.title}
                      </h3>
                      <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        {fee > 0 ? `NPR ${fee}` : "Free"}
                      </span>
                    </div>
                    {f.event_name ? (
                      <p className="mb-1 text-[11px] font-medium text-sky-600 dark:text-sky-400">{f.event_name}</p>
                    ) : null}
                    {f.description ? (
                      <p className={cn("line-clamp-2 text-xs leading-relaxed text-muted-foreground", layout === "grid2" ? "mb-1.5" : "mb-3")}>{f.description}</p>
                    ) : (
                      <div className={layout === "grid2" ? "mb-1.5" : "mb-3"} />
                    )}
                    <p className={cn("text-[11px] text-muted-foreground", layout === "grid2" ? "mb-1.5" : "mb-3")}>
                      {f.registration_count ?? 0}
                      {f.max_registrations != null ? ` / ${f.max_registrations}` : ""} registered
                    </p>
                    <p className="text-[11px] font-medium text-sky-600 dark:text-sky-400 lg:hidden">Tap card to open form →</p>
                  </a>
                ) : (
                  <div className="p-4">
                    <h3 className="text-sm font-semibold text-card-foreground">{f.title}</h3>
                    <p className="mt-2 text-xs text-muted-foreground">Form link unavailable</p>
                  </div>
                )}
                {href ? (
                  <div className={cn("flex items-center gap-1.5 border-t border-border", layout === "grid2" ? "px-2.5 py-2" : "px-4 py-3")}>
                    <Button asChild size="sm" className="min-w-0 flex-1 px-2 text-xs">
                      <a href={href}>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Submit form</span>
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="secondary" className="min-w-0 flex-1 px-2 text-xs">
                      <a href={`${href}?view=list`} onClick={(e) => e.stopPropagation()}>
                        <List className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">View list</span>
                      </a>
                    </Button>
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      title="Share on WhatsApp"
                      className={cn("shrink-0 text-emerald-700 hover:text-emerald-600 dark:text-emerald-300", layout === "grid2" ? "px-2.5" : "px-2")}
                    >
                      <a
                        href={whatsappShareUrl(formShareText(f.title, absoluteUrl(href), fee))}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        aria-label="Share on WhatsApp"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                        {layout === "grid2" ? null : <span className="truncate">Share</span>}
                      </a>
                    </Button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
