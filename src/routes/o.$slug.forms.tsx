import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Loader2 } from "lucide-react";
import { OrganizerSubnav } from "@/components/OrganizerSubnav";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { getOrganizerBySlug } from "@/lib/organizers";
import { listForms } from "@/lib/forms";
import { isFormOpen } from "@/lib/forms-schema";

export const Route = createFileRoute("/o/$slug/forms")({
  ssr: false,
  head: ({ params }) => ({
    meta: [
      { title: `Active Forms — ${params.slug} — NepARENA` },
      { name: "description", content: "Register for open competitions or submit your verified entry." },
      { property: "og:title", content: `Active Forms — ${params.slug} — NepARENA` },
      { property: "og:description", content: "Register for open competitions or submit your verified entry." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrganizerFormsPage,
});

function OrganizerFormsPage() {
  const { slug } = Route.useParams();

  const organizerQ = useQuery({
    queryKey: ["organizer", slug],
    queryFn: () => getOrganizerBySlug(slug),
    enabled: !!slug,
  });

  const formsQ = useQuery({
    queryKey: ["active_forms", organizerQ.data?.id],
    queryFn: () => listForms(organizerQ.data!.id, true),
    enabled: !!organizerQ.data?.id,
    refetchInterval: 30000,
  });

  const organizer = organizerQ.data;
  const forms = (formsQ.data ?? []).filter((f) => isFormOpen(f));

  if (organizerQ.isPending) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="grid min-h-[50vh] place-items-center">
          <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        </div>
      </PageShell>
    );
  }

  if (!organizer) {
    return (
      <PageShell force="platform" hideChrome>
        <OrganizerSubnav title="Forms" />
        <div className="mx-auto max-w-3xl px-4 py-16 text-center text-slate-300">
          Organizer not found.
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell force="platform" hideChrome>
      <OrganizerSubnav title="Forms" />
      <div className="mx-auto max-w-3xl px-4 pb-20 pt-4 text-white">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Active Forms</h1>
            <p className="mt-1 text-sm text-slate-400">
              Register for open competitions or submit your verified entry.
            </p>
          </div>
          <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">
            {forms.length} Active
          </span>
        </div>

        {formsQ.isPending ? (
          <div className="grid place-items-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
          </div>
        ) : formsQ.isError ? (
          <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-[#0d111a] px-6 py-12 text-center">
            <ClipboardList className="mx-auto mb-4 h-10 w-10 text-slate-500" />
            <h2 className="text-lg font-semibold">Forms Could Not Load</h2>
            <p className="mt-2 text-sm text-slate-400">Please check your connection and try again.</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => void formsQ.refetch()}>Retry</Button>
          </div>
        ) : forms.length === 0 ? (
          <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-[#0d111a] px-6 py-12 text-center">
            <ClipboardList className="mx-auto mb-4 h-10 w-10 text-slate-500" />
            <h2 className="text-lg font-semibold">No Active Forms Right Now</h2>
            <p className="mt-2 text-sm text-slate-400">
              Check back soon when {organizer.name} opens the next registration.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {forms.map((f) => {
              const fee = Number((f as { registration_fee?: number }).registration_fee ?? 0);
              const slots =
                f.max_registrations != null
                  ? `${f.registration_count ?? 0} / ${f.max_registrations}`
                  : `${f.registration_count ?? 0} registered`;
              return (
                <article
                  key={f.id}
                  className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111a]"
                >
                  {f.cover_image ? (
                    <img
                      src={f.cover_image}
                      alt=""
                      className="h-36 w-full object-cover border-b border-white/10"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-28 items-center justify-center border-b border-white/10 bg-[#121826]">
                      <ClipboardList className="h-8 w-8 text-slate-500" />
                    </div>
                  )}
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="font-semibold leading-snug">{f.title}</h3>
                      <span className="shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        {fee > 0 ? `NPR ${fee}` : "Free"}
                      </span>
                    </div>
                    {f.description ? (
                      <p className="line-clamp-2 text-xs text-slate-400">{f.description}</p>
                    ) : null}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span>{slots} slots</span>
                      {f.end_date ? (
                        <span>Closes {new Date(f.end_date).toLocaleDateString()}</span>
                      ) : (
                        <span>Open registration</span>
                      )}
                    </div>
                    <Button asChild className="w-full" variant="secondary">
                      <Link
                        to="/$orgName/forms/$formId"
                        params={{ orgName: organizer.slug, formId: f.id }}
                      >
                        Register Now
                      </Link>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </PageShell>
  );
}
