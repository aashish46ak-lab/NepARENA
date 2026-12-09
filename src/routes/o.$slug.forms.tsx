import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Loader2, Search } from "lucide-react";
import { OrganizerSubnav } from "@/components/OrganizerSubnav";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getOrganizerBySlug } from "@/lib/organizers";
import { listForms, listRegistrations, type Registration } from "@/lib/forms";
import { isFormOpen, type RegistrationForm } from "@/lib/forms-schema";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/o/$slug/forms")({
  ssr: false,
  validateSearch: (s: { form?: string }): { form?: string } => ({
    form: typeof s.form === "string" ? s.form : undefined,
  }),
  head: ({ params }) => ({
    meta: [
      { title: `Active Forms — ${params.slug} — NepARENA` },
      { name: "description", content: "Register for open competitions or view the entry list." },
    ],
  }),
  component: OrganizerFormsPage,
});

function answerText(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}

function primaryName(form: RegistrationForm, row: Registration): string {
  const nameField = form.fields.find((f) => /full\s*name|display\s*name|^name$/i.test(f.label));
  if (nameField && row.submission_data[nameField.id]) return answerText(row.submission_data[nameField.id]);
  return row.profile?.full_name || row.profile?.username || row.user_email || "Player";
}

function OrganizerFormsPage() {
  const { slug } = Route.useParams();
  const { form: formIdFromSearch } = Route.useSearch();
  const [q, setQ] = useState("");
  const [selectedFormId, setSelectedFormId] = useState<string | null>(formIdFromSearch ?? null);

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
  const selectedForm =
    forms.find((f) => f.id === selectedFormId) ??
    (formIdFromSearch ? forms.find((f) => f.id === formIdFromSearch) : null);

  const regsQ = useQuery({
    queryKey: ["form_regs_public_list", selectedForm?.id],
    enabled: !!selectedForm?.id,
    queryFn: () => listRegistrations([selectedForm!.id]),
  });

  const filteredRegs = useMemo(() => {
    const rows = regsQ.data ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle || !selectedForm) return rows;
    return rows.filter((row) =>
      [primaryName(selectedForm, row), row.user_email, ...Object.values(row.submission_data || {}).map(answerText)]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [regsQ.data, q, selectedForm]);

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
        <div className="mx-auto max-w-3xl px-4 py-16 text-center text-slate-300">Organizer not found.</div>
      </PageShell>
    );
  }

  if (selectedForm) {
    const fields = selectedForm.fields.filter(
      (f) => f.visible && !["heading", "info", "file", "image"].includes(f.field_type),
    );
    return (
      <PageShell force="platform" hideChrome>
        <OrganizerSubnav title="Forms" />
        <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 text-white">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelectedFormId(null)}>
              ← All forms
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-bold">{selectedForm.title}</h1>
              <p className="text-xs text-slate-400">
                {selectedForm.event_name || organizer.name} · {regsQ.data?.length ?? 0} entries
              </p>
            </div>
            <Button asChild size="sm">
              <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: selectedForm.id }}>
                Submit form
              </Link>
            </Button>
          </div>

          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players…" className="pl-9" />
          </div>

          {regsQ.isPending ? (
            <div className="grid place-items-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
            </div>
          ) : filteredRegs.length === 0 ? (
            <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-10 text-center text-sm text-slate-400">
              No submissions yet.
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto rounded-xl border border-white/10 md:block">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="bg-white/[0.04] text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Player</th>
                      {fields.slice(0, 4).map((f) => (
                        <th key={f.id} className="px-3 py-2.5 whitespace-nowrap">{f.label}</th>
                      ))}
                      <th className="px-3 py-2.5">Payment</th>
                      <th className="px-3 py-2.5">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRegs.map((row, i) => {
                      const name = primaryName(selectedForm, row);
                      const pay = row.payment_status === "paid" ? "Paid" : "Pending";
                      return (
                        <tr key={row.id} className="border-t border-white/10">
                          <td className="px-3 py-2.5 text-slate-500">{i + 1}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <Avatar className="h-8 w-8">
                                <AvatarImage src={row.profile?.avatar_url || undefined} />
                                <AvatarFallback className="text-[10px]">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <p className="truncate font-medium">{name}</p>
                                <p className="truncate text-xs text-slate-500">{row.user_email}</p>
                              </div>
                            </div>
                          </td>
                          {fields.slice(0, 4).map((f) => (
                            <td key={f.id} className="max-w-[8rem] px-3 py-2.5">
                              <span className="line-clamp-2">{answerText(row.submission_data[f.id])}</span>
                            </td>
                          ))}
                          <td className="px-3 py-2.5">
                            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", pay === "Paid" ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-400")}>
                              {pay}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-400">{new Date(row.submitted_at).toLocaleString()}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 md:hidden">
                {filteredRegs.map((row, i) => {
                  const name = primaryName(selectedForm, row);
                  const pay = row.payment_status === "paid" ? "Paid" : "Pending";
                  return (
                    <article key={row.id} className="rounded-xl border border-white/10 bg-[#0d111a] p-3">
                      <div className="mb-2 flex items-center gap-2">
                        <Avatar className="h-9 w-9">
                          <AvatarImage src={row.profile?.avatar_url || undefined} />
                          <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">#{i + 1} · {name}</p>
                          <p className="truncate text-xs text-slate-500">{row.user_email}</p>
                        </div>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", pay === "Paid" ? "bg-emerald-500/15 text-emerald-400" : "bg-amber-500/15 text-amber-400")}>
                          {pay}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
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
            <p className="mt-1 text-sm text-slate-400">Open a form to register, or view the entry list.</p>
          </div>
          <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">
            {forms.length} Active
          </span>
        </div>

        {formsQ.isPending ? (
          <div className="grid place-items-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
          </div>
        ) : forms.length === 0 ? (
          <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-[#0d111a] px-6 py-12 text-center">
            <ClipboardList className="mx-auto mb-4 h-10 w-10 text-slate-500" />
            <h2 className="text-lg font-semibold">No Active Forms Right Now</h2>
            <p className="mt-2 text-sm text-slate-400">Check back soon when {organizer.name} opens the next registration.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {forms.map((f) => {
              const fee = Number(f.registration_fee ?? 0);
              const slots =
                f.max_registrations != null
                  ? `${f.registration_count ?? 0} / ${f.max_registrations}`
                  : `${f.registration_count ?? 0} registered`;
              return (
                <article key={f.id} className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111a]">
                  <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }} className="block">
                    {f.cover_image ? (
                      <img src={f.cover_image} alt="" className="h-36 w-full border-b border-white/10 object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-28 items-center justify-center border-b border-white/10 bg-[#121826]">
                        <ClipboardList className="h-8 w-8 text-slate-500" />
                      </div>
                    )}
                  </Link>
                  <div className="space-y-3 p-4">
                    <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>
                      <h3 className="font-semibold leading-snug hover:text-sky-300">{f.title}</h3>
                    </Link>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span>{slots}</span>
                      <span>{fee > 0 ? `NPR ${fee}` : "Free"}</span>
                    </div>
                    <div className="flex gap-2">
                      <Button asChild className="flex-1" size="sm">
                        <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>Submit form</Link>
                      </Button>
                      <Button className="flex-1" size="sm" variant="secondary" onClick={() => setSelectedFormId(f.id)}>
                        View list
                      </Button>
                    </div>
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
