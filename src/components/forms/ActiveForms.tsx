import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listForms } from "@/lib/forms";
import { isFormOpen } from "@/lib/forms-schema";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ClipboardList, ArrowUpRight, List } from "lucide-react";

export function ActiveForms({
  organizerId,
  orgSlug,
  title = "Active Forms",
}: {
  organizerId?: string;
  /** When organizer join is unavailable (anon RLS), pass the known slug for links. */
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
    <section className="py-4 min-w-0">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
        <ClipboardList className="h-4 w-4 text-primary" />
        {title}
      </h2>
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-40 w-full rounded-lg" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="flex items-center justify-between gap-3 border-y border-border py-4">
          <p className="text-sm text-muted-foreground">Forms are temporarily unavailable.</p>
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : forms.length === 0 ? (
        <p className="border-y border-border py-5 text-sm text-muted-foreground">No open registrations right now.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {forms.map((f) => {
            const slug = f.organizer?.slug || orgSlug;
            return (
              <article key={f.id} className="min-w-0 rounded-lg border border-border bg-card p-4">
                <div className="mb-3 flex items-center gap-2">
                  {f.organizer?.logo_url ? (
                    <img loading="lazy" src={f.organizer.logo_url} alt="" className="h-8 w-8 rounded-md object-cover" />
                  ) : (
                    <ClipboardList className="h-8 w-8 text-muted-foreground" />
                  )}
                  <span className="truncate text-xs text-muted-foreground">
                    {f.organizer?.name || f.event_name || "Registration"}
                  </span>
                </div>
                <h3 className="font-semibold break-words">{f.title}</h3>
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{f.description}</p>
                <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{f.end_date ? `Closes ${new Date(f.end_date).toLocaleDateString()}` : "Open registration"}</span>
                  <span>
                    {f.registration_count ?? 0}
                    {f.max_registrations ? ` / ${f.max_registrations}` : ""} registered
                  </span>
                </div>
                {slug ? (
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <Button asChild variant="outline" className="w-full">
                      <Link to="/o/$slug/forms" params={{ slug }}>
                        <List className="h-4 w-4" />
                        View list
                      </Link>
                    </Button>
                    <Button asChild className="w-full" variant="secondary">
                      <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>
                        Submit form
                        <ArrowUpRight className="h-4 w-4" />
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
