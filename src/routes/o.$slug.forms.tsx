import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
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
  validateSearch: (s: Record<string, unknown>): { form?: string } => ({
    form: typeof s.form === "string" && s.form.length > 0 ? s.form : undefined,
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
  const search = Route.useSearch();
  const formIdFromSearch = search.form;
  const [q, setQ] = useState("");
  const [selectedFormId, setSelectedFormId] = useState<string | null>(formIdFromSearch ?? null);

  useEffect(() => {
    if (formIdFromSearch) setSelectedFormId(formIdFromSearch);
  }, [formIdFromSearch]);

  const organizerQ = useQuery({
    queryKey: ["organizer", slug],
    queryFn: () => getOrganizerBySlug(slug),
    enabled: !!slug,
  });

  const formsQ = useQuery({
    queryKey: ["org_forms_all", organizerQ.data?.id],
    queryFn: () => listForms(organizerQ.data!.id, false),
    enabled: !!organizerQ.data?.id,
    refetchInterval: 30000,
  });

  const organizer = organizerQ.data;
  const allForms = formsQ.data ?? [];
  const openForms = allForms.filter((f) => isFormOpen(f));
  const selectedForm =
    allForms.find((f) => f.id === selectedFormId) ||
    (formIdFromSearch ? allForms.find((f) => f.id === formIdFromSearch) : undefined) ||
    null;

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
        <div className="mx-auto max-w-3xl px-4 py-16 text-center text-muted-foreground">Organizer not found.</div>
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
        <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 text-foreground">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelectedFormId(null)}>
              ← All forms
            </Button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-bold">{selectedForm.title}</h1>
              <p className="text-xs text-muted-foreground">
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
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players…" className="pl-9" />
          </div>
          {regsQ.isPending ? (
            <div className="grid place-items-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
            </div>
          ) : filteredRegs.length === 0 ? (
            <p className="rounded-xl border border-border bg-muted px-4 py-10 text-center text-sm text-muted-foreground">
              No submissions yet.
            </p>
          ) : (
            <>
            <div className="space-y-2 sm:hidden">
              {filteredRegs.map((row) => {
                const name = primaryName(selectedForm, row);
                const pay = row.payment_status === "paid" ? "Paid" : "Pending";
                return (
                  <div key={row.id} className="rounded-2xl border border-border bg-card p-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarImage src={row.profile?.avatar_url || undefined} />
                        <AvatarFallback className="text-[10px]">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{name}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{row.user_email}</p>
                      </div>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", pay === "Paid" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-400")}>
                        {pay}
                      </span>
                    </div>
                    <div className="mt-2 space-y-1">
                      {fields.slice(0, 3).map((f) => (
                        <p key={f.id} className="flex items-center justify-between gap-3 text-xs">
                          <span className="shrink-0 text-muted-foreground">{f.label}</span>
                          <span className="truncate font-medium">{answerText(row.submission_data[f.id])}</span>
                        </p>
                      ))}
                      <p className="pt-0.5 text-[11px] capitalize text-muted-foreground">
                        {row.status} · {new Date(row.submitted_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto rounded-xl border border-border sm:block">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">Player</th>
                    {fields.slice(0, 5).map((f) => (
                      <th key={f.id} className="whitespace-nowrap px-3 py-2.5">{f.label}</th>
                    ))}
                    <th className="px-3 py-2.5">Payment</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRegs.map((row, i) => {
                    const name = primaryName(selectedForm, row);
                    const pay = row.payment_status === "paid" ? "Paid" : "Pending";
                    return (
                      <tr key={row.id} className="border-t border-border">
                        <td className="px-3 py-2.5 text-muted-foreground">{i + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <Avatar className="h-8 w-8">
                              <AvatarImage src={row.profile?.avatar_url || undefined} />
                              <AvatarFallback className="text-[10px]">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="truncate font-medium">{name}</p>
                              <p className="truncate text-xs text-muted-foreground">{row.user_email}</p>
                            </div>
                          </div>
                        </td>
                        {fields.slice(0, 5).map((f) => (
                          <td key={f.id} className="max-w-[8rem] px-3 py-2.5">
                            <span className="line-clamp-2">{answerText(row.submission_data[f.id])}</span>
                          </td>
                        ))}
                        <td className="px-3 py-2.5">
                          <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", pay === "Paid" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-400")}>
                            {pay}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 capitalize text-xs text-muted-foreground">{row.status}</td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">{new Date(row.submitted_at).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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
      <div className="mx-auto max-w-3xl px-4 pb-20 pt-4 text-foreground">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Active Forms</h1>
            <p className="mt-1 text-sm text-muted-foreground">Open a form to register, or view the entry list.</p>
          </div>
          <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-foreground">
            {openForms.length} Active
          </span>
        </div>
        {formsQ.isPending ? (
          <div className="grid place-items-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
          </div>
        ) : openForms.length === 0 ? (
          <div className="mx-auto max-w-md rounded-2xl border border-border bg-card px-6 py-12 text-center">
            <ClipboardList className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
            <h2 className="text-lg font-semibold">No Active Forms Right Now</h2>
            <p className="mt-2 text-sm text-muted-foreground">Check back soon when {organizer.name} opens the next registration.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {openForms.map((f) => {
              const fee = Number(f.registration_fee ?? 0);
              const slots =
                f.max_registrations != null
                  ? `${f.registration_count ?? 0} / ${f.max_registrations}`
                  : `${f.registration_count ?? 0} registered`;
              return (
                <article key={f.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }} className="block">
                    {f.cover_image ? (
                      <img src={f.cover_image} alt="" className="h-32 w-full border-b border-border object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-24 items-center justify-center border-b border-border bg-card">
                        <ClipboardList className="h-8 w-8 text-muted-foreground" />
                      </div>
                    )}
                  </Link>
                  <div className="space-y-2.5 p-3.5">
                    <Link to="/$orgName/forms/$formId" params={{ orgName: slug, formId: f.id }}>
                      <h3 className="font-semibold leading-snug hover:text-sky-600 dark:text-sky-300">{f.title}</h3>
                    </Link>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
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
