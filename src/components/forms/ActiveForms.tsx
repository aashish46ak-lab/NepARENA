import { useQuery } from "@tanstack/react-query";
import { ExternalLink, List } from "lucide-react";
import { listForms } from "@/lib/forms";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function ActiveForms({
  organizerId,
  orgSlug,
  title = "Open registrations",
}: {
  organizerId?: string;
  orgSlug?: string;
  title?: string;
}) {
  const { data, isPending, isError } = useQuery({
    queryKey: ["active_forms", organizerId],
    queryFn: () => listForms(organizerId),
  });

  const forms = data ?? [];

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">{title}</h2>
      </div>
      {isPending ? (
        <Skeleton className="h-28 w-full rounded-2xl" />
      ) : isError ? (
        <p className="rounded-2xl border border-white/10 px-4 py-6 text-center text-sm text-neutral-500">
          Forms could not be loaded.
        </p>
      ) : forms.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-neutral-500">
          No open forms right now.
        </p>
      ) : (
        <div className="space-y-3">
          {forms.map((f) => {
            const fee = Number(f.registration_fee || 0);
            const slug = (f.organizer?.slug || orgSlug || "").trim();
            return (
              <article
                key={f.id}
                className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]"
              >
                {slug ? (
                  <a href={`/${slug}/forms/${f.id}`} className="group block p-4">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 text-sm font-semibold text-white group-hover:text-sky-200">
                        {f.title}
                      </h3>
                      <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        {fee > 0 ? `NPR ${fee}` : "Free"}
                      </span>
                    </div>
                    {f.event_name ? (
                      <p className="mb-1 text-[11px] text-sky-300/90">{f.event_name}</p>
                    ) : null}
                    {f.description ? (
                      <p className="mb-3 line-clamp-2 text-xs text-neutral-400">{f.description}</p>
                    ) : (
                      <div className="mb-3" />
                    )}
                    <p className="mb-3 text-[11px] text-neutral-500">
                      {f.registration_count ?? 0}
                      {f.max_registrations != null ? ` / ${f.max_registrations}` : ""} registered
                    </p>
                    <p className="text-[11px] font-medium text-sky-400/90">Tap card to open form →</p>
                  </a>
                ) : (
                  <div className="p-4">
                    <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                    <p className="mt-2 text-xs text-neutral-500">Form link unavailable</p>
                  </div>
                )}
                {slug ? (
                  <div className="flex gap-2 border-t border-white/10 px-4 py-3">
                    <Button asChild size="sm" className="flex-1">
                      <a href={`/${slug}/forms/${f.id}`}>
                        <ExternalLink className="h-3.5 w-3.5" />
                        Submit form
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="secondary" className="flex-1">
                      <a
                        href={`/${slug}/forms/${f.id}?view=list`}
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <List className="h-3.5 w-3.5" />
                        View list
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
