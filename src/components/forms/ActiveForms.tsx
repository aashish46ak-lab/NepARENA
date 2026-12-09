import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listForms, listRegistrations } from "@/lib/forms";
import { isFormOpen } from "@/lib/forms-schema";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ClipboardList, ExternalLink, List } from "lucide-react";
import { supabase } from "@/lib/supabase";

export function ActiveForms({
  organizerId,
  orgSlug,
  title = "Active Forms",
  showProfiles = false,
}: {
  organizerId?: string;
  orgSlug?: string;
  title?: string;
  showProfiles?: boolean;
}) {
  const query = useQuery({
    queryKey: ["active_forms", organizerId ?? "all"],
    queryFn: async () => {
      const forms = await listForms(organizerId, true);
      const missing = forms.filter((f) => !f.organizer?.slug);
      if (missing.length) {
        const ids = [...new Set(missing.map((f) => f.organizer_id).filter(Boolean))];
        if (ids.length) {
          const { data: orgs } = await supabase
            .from("organizers")
            .select("id, name, slug, logo_url")
            .in("id", ids);
          const map = new Map(
            (orgs ?? []).map((o: { id: string; name: string; slug: string; logo_url: string | null }) => [
              o.id,
              { name: o.name, slug: o.slug, logo_url: o.logo_url },
            ]),
          );
          for (const f of forms) {
            if (!f.organizer?.slug) {
              const o = map.get(f.organizer_id);
              if (o) f.organizer = o;
            }
          }
        }
      }
      if (orgSlug) {
        for (const f of forms) {
          if (!f.organizer?.slug) {
            f.organizer = {
              name: f.event_name || orgSlug,
              slug: orgSlug,
              logo_url: f.organizer?.logo_url ?? null,
            };
          }
        }
      }
      return forms;
    },
    refetchInterval: 30000,
  });

  const forms = (query.data ?? []).filter((f) => isFormOpen(f));
  const formIds = forms.map((f) => f.id);

  const regsQ = useQuery({
    queryKey: ["active_form_regs_preview", formIds.join(",")],
    enabled: showProfiles && formIds.length > 0,
    queryFn: () => listRegistrations(formIds),
    staleTime: 20_000,
  });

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
            const preview = showProfiles
              ? (regsQ.data ?? []).filter((r) => r.form_id === f.id).slice(0, 8)
              : [];
            const cardInner = (
              <>
                {f.cover_image ? (
                  <img src={f.cover_image} alt="" className="mb-3 aspect-[16/9] w-full rounded-lg object-cover" />
                ) : (
                  <div className="mb-3 flex aspect-[16/9] w-full items-center justify-center rounded-lg bg-white/[0.04]">
                    <ClipboardList className="h-8 w-8 text-neutral-600" />
                  </div>
                )}
                <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                {f.event_name ? <p className="mt-0.5 text-xs text-neutral-400">{f.event_name}</p> : null}
                {f.organizer?.name ? <p className="mt-0.5 text-[11px] text-sky-400/80">{f.organizer.name}</p> : null}
                <p className="mb-1 mt-2 text-[11px] text-neutral-500">
                  {f.registration_count ?? 0}
                  {f.max_registrations != null ? ` / ${f.max_registrations}` : ""} registered
                  {fee > 0 ? ` · Rs ${fee}` : " · Free"}
                </p>
                {preview.length > 0 ? (
                  <div className="mb-2 flex items-center gap-1.5 pt-1">
                    <div className="flex -space-x-2">
                      {preview.map((r) => {
                        const name =
                          r.profile?.full_name || r.profile?.username || r.user_email?.split("@")[0] || "?";
                        return (
                          <Avatar key={r.id} className="h-7 w-7 border-2 border-[#121212] ring-0" title={name}>
                            <AvatarImage src={r.profile?.avatar_url || undefined} alt={name} />
                            <AvatarFallback className="text-[9px] font-semibold">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                          </Avatar>
                        );
                      })}
                    </div>
                    {(f.registration_count ?? 0) > preview.length ? (
                      <span className="text-[10px] text-neutral-500">+{(f.registration_count ?? 0) - preview.length} more</span>
                    ) : null}
                  </div>
                ) : null}
                <p className="text-[11px] font-medium text-sky-400/90">Tap card to open form →</p>
              </>
            );
            return (
              <article key={f.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] transition hover:border-white/20 hover:bg-white/[0.05]">
                {formParams ? (
                  <Link to="/$orgName/forms/$formId" params={formParams} className="block cursor-pointer p-4">{cardInner}</Link>
                ) : (
                  <div className="block p-4 opacity-90">{cardInner}</div>
                )}
                {slug ? (
                  <div className="flex gap-2 border-t border-white/10 px-4 py-3">
                    <Button asChild size="sm" className="flex-1">
                      <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>
                        <ExternalLink className="h-3.5 w-3.5" /> Submit form
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="secondary" className="flex-1">
                      <Link to="/o/$slug/forms" params={{ slug }} search={{ form: f.id } as never}>
                        <List className="h-3.5 w-3.5" /> View list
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
