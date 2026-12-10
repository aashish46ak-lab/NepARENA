import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listForms } from "@/lib/forms";
import { isFormOpen } from "@/lib/forms-schema";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ClipboardList, ExternalLink, List } from "lucide-react";

export function ActiveForms({
  organizerId,
  orgSlug,
  title = "Active Forms",
}: {
  organizerId?: string;
  orgSlug?: string;
  title?: string;
}) {
  const query = useQuery({
    queryKey: ["active_forms", organizerId],
    queryFn: () => listForms(organizerId),
    refetchInterval: 30000,
  });
  const forms = (query.data ?? []).filter((f) => isFormOpen(f));

  return (
    <section className="min-w-0 py-2">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
        <ClipboardList className="h-4 w-4 text-sky-400" />
        {title}
      </h2>
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4">
          <p className="text-sm text-neutral-400">Forms are temporarily unavailable.</p>
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : forms.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-5 text-sm text-neutral-400">
          No open registrations right now.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {forms.map((f) => {
            const slug = (f.organizer?.slug || orgSlug || "").trim();
            const fee = Number(f.registration_fee || 0);
            const formParams = slug ? { orgName: slug, formId: f.id } : null;
            return (
              <article
                key={f.id}
                className="group min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] transition hover:border-sky-400/40 hover:bg-white/[0.05]"
              >
                {formParams ? (
                  <Link
                    to="/$orgName/forms/$formId"
                    params={formParams}
                    className="block p-3 outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:p-4"
                  >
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
                  </Link>
                ) : (
                  <div className="p-4">
                    <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                    <p className="mt-2 text-xs text-neutral-500">Form link unavailable</p>
                  </div>
                )}
                {slug ? (
                  <div className="flex gap-2 border-t border-white/10 px-3 py-2.5 sm:px-4 sm:py-3">
                    <Button asChild size="sm" className="flex-1">
                      <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>
                        <ExternalLink className="h-3.5 w-3.5" />
                        Submit form
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="secondary" className="flex-1">
                      <Link to="/$orgName/forms/$formId/list" params={{ orgName: slug, formId: f.id }}>
                        <List className="h-3.5 w-3.5" />
                        View list
                      </Link>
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
