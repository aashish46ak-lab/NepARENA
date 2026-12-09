import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft, Check, Copy, Download, ExternalLink, FileImage, Loader2, Pencil, Plus, Trash2, Users, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  attachmentLink, deleteForm, deleteRegistration, listOrganizerForms, listRegistrations, saveForm,
  setRegistrationStatus, type Registration,
} from "@/lib/forms";
import type { FormField, RegistrationForm } from "@/lib/forms-schema";
import { FormBuilder } from "./FormBuilder";

type Filter = "all" | "active" | "draft" | "closed";

function Confirm({ label, onConfirm, children }: { label: string; onConfirm: () => void; children: ReactNode }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}</AlertDialogTitle>
          <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function csvCell(value: unknown) {
  const text = Array.isArray(value) ? value.join("; ") : value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function displayFields(form: RegistrationForm): FormField[] {
  return form.fields.filter((f) => f.visible && !["heading", "info", "file", "image"].includes(f.field_type));
}

function paymentField(form: RegistrationForm): FormField | undefined {
  return form.fields.find(
    (f) =>
      f.visible &&
      (f.field_type === "image" || f.field_type === "file") &&
      /payment|screenshot|ss|slip|esewa|khalti|receipt|qr/i.test(`${f.label} ${f.description || ""}`),
  );
}

function paymentStatusLabel(form: RegistrationForm, row: Registration): string {
  const fee = Number(form.registration_fee || 0);
  const pf = paymentField(form);
  const hasSs = !!(pf && row.submission_data[pf.id]);
  if (!pf && fee <= 0) return "—";
  if (hasSs) return "Paid (SS)";
  if (fee > 0) return "Unpaid";
  return "No SS";
}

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

async function downloadEntryPng(opts: {
  form: RegistrationForm;
  row: Registration;
  sn: number;
  logoUrl?: string | null;
}) {
  const { form, row, sn, logoUrl } = opts;
  const fields = displayFields(form);
  const w = 900;
  const rowH = 28;
  const headerH = 140;
  const h = headerH + 40 + fields.length * rowH + 100;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#1e3a5f";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  if (logoUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.crossOrigin = "anonymous";
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = logoUrl;
      });
      ctx.drawImage(img, 32, 28, 64, 64);
    } catch {
      /* optional */
    }
  }

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 28px system-ui, sans-serif";
  ctx.fillText((form.event_name || form.title || "Registration").slice(0, 48), 110, 52);
  ctx.font = "16px system-ui, sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(form.title.slice(0, 60), 110, 80);
  ctx.fillText(`Entry #${sn} · ${new Date(row.submitted_at).toLocaleString()}`, 110, 104);

  const pay = paymentStatusLabel(form, row);
  ctx.fillStyle = pay.startsWith("Paid") ? "#34d399" : pay === "Unpaid" ? "#fbbf24" : "#94a3b8";
  ctx.font = "bold 14px system-ui, sans-serif";
  ctx.fillText(`Payment: ${pay}`, 110, 128);
  ctx.fillStyle = "#64748b";
  ctx.fillText(`Status: ${row.status.toUpperCase()}`, 320, 128);

  let y = headerH + 20;
  ctx.font = "bold 13px system-ui, sans-serif";
  ctx.fillStyle = "#38bdf8";
  ctx.fillText("SN", 40, y);
  ctx.fillText("FIELD", 90, y);
  ctx.fillText("ANSWER", 360, y);
  y += 12;
  ctx.strokeStyle = "#1e293b";
  ctx.beginPath();
  ctx.moveTo(32, y);
  ctx.lineTo(w - 32, y);
  ctx.stroke();
  y += 24;

  ctx.font = "14px system-ui, sans-serif";
  for (const field of fields) {
    ctx.fillStyle = "#64748b";
    ctx.fillText(String(sn), 40, y);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(field.label.slice(0, 28), 90, y);
    ctx.fillStyle = "#f1f5f9";
    ctx.fillText(answerText(row.submission_data[field.id]).slice(0, 48), 360, y);
    y += rowH;
  }

  ctx.fillStyle = "#475569";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(`Email: ${row.user_email}`, 40, h - 36);
  ctx.fillText("NepARENA Registration", w - 200, h - 36);

  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${form.title.replace(/[^a-z0-9]+/gi, "-")}-entry-${sn}.png`;
  a.click();
}

export function FormsPanel({ organizerId, orgSlug }: { organizerId: string | null; orgSlug: string | null }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RegistrationForm | null>(null);
  const [viewing, setViewing] = useState<RegistrationForm | null>(null);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const forms = useQuery({
    queryKey: ["org_forms", organizerId],
    enabled: !!organizerId,
    queryFn: () => listOrganizerForms(organizerId!),
  });
  const formIds = (forms.data ?? []).map((form) => form.id);
  const registrations = useQuery({
    queryKey: ["org_form_regs", organizerId, formIds.join(",")],
    enabled: formIds.length > 0,
    queryFn: () => listRegistrations(formIds),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["org_forms", organizerId] });
    void queryClient.invalidateQueries({ queryKey: ["org_form_regs"] });
    void queryClient.invalidateQueries({ queryKey: ["active_forms"] });
  };
  const closeBuilder = () => {
    setCreating(false);
    setEditing(null);
  };
  const publicLink = (form: RegistrationForm) => `${window.location.origin}/${orgSlug}/forms/${form.id}`;
  const copyLink = async (form: RegistrationForm) => {
    if (!orgSlug) return;
    try {
      await navigator.clipboard.writeText(publicLink(form));
      toast.success("Public form link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };
  const duplicate = async (form: RegistrationForm) => {
    try {
      await saveForm({
        ...form,
        id: crypto.randomUUID(),
        title: `${form.title} (copy)`.slice(0, 150),
        status: "draft",
        fields: form.fields.map((field) => ({ ...field, id: crypto.randomUUID() })),
      });
      toast.success("Form duplicated as a draft");
      refresh();
    } catch (duplicateError) {
      toast.error(duplicateError instanceof Error ? duplicateError.message : "Duplicate failed");
    }
  };
  const changeStatus = async (form: RegistrationForm, status: RegistrationForm["status"]) => {
    if (status === form.status) return;
    setStatusBusy(form.id);
    try {
      await saveForm({ ...form, status });
      toast.success(`Form marked ${status}`);
      refresh();
    } catch (statusError) {
      toast.error(statusError instanceof Error ? statusError.message : "Could not update the status");
    } finally {
      setStatusBusy(null);
    }
  };

  if (!organizerId) return <p className="text-sm text-muted-foreground">Select an organizer to manage forms.</p>;
  if (creating || editing)
    return (
      <FormBuilder
        organizerId={organizerId}
        initialForm={editing ?? undefined}
        onCancel={closeBuilder}
        onSaved={() => {
          toast.success(editing ? "Form updated" : "Form created and added to the list");
          closeBuilder();
          refresh();
        }}
      />
    );
  if (viewing)
    return (
      <Registrations
        form={viewing}
        rows={(registrations.data ?? []).filter((row) => row.form_id === viewing.id)}
        loading={registrations.isPending}
        loadError={registrations.isError}
        onBack={() => setViewing(null)}
        onChanged={refresh}
        orgSlug={orgSlug}
      />
    );

  const all = forms.data ?? [];
  const shown = filter === "all" ? all : all.filter((form) => form.status === filter);
  const stats = [
    ["All Forms", all.length],
    ["Active", all.filter((form) => form.status === "active").length],
    ["Drafts", all.filter((form) => form.status === "draft").length],
    ["Closed", all.filter((form) => form.status === "closed").length],
    ["Submissions", registrations.data?.length ?? 0],
  ] as const;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">Registration Forms</h2>
          <p className="text-xs text-muted-foreground">Create forms, share links, and review player entries.</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New Form
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1">
        {(["all", "active", "draft", "closed"] as Filter[]).map((key) => (
          <Button key={key} size="sm" variant={filter === key ? "default" : "ghost"} onClick={() => setFilter(key)}>
            {key}
          </Button>
        ))}
      </div>

      {forms.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : forms.isError ? (
        <p className="text-sm text-destructive">Could not load forms.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No forms in this filter.</p>
      ) : (
        <div className="space-y-3">
          {shown.map((form) => (
            <article key={form.id} className="min-w-0 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold break-words">{form.title}</h3>
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      {form.status}
                    </span>
                    {Number(form.registration_fee) > 0 && (
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                        NPR {form.registration_fee}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{form.description || form.event_name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {form.registration_count ?? 0}
                    {form.max_registrations != null ? ` / ${form.max_registrations}` : ""} registered
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <select
                    aria-label={`Status for ${form.title}`}
                    value={form.status}
                    disabled={statusBusy === form.id}
                    onChange={(event) => void changeStatus(form, event.target.value as RegistrationForm["status"])}
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                    <option value="closed">Closed</option>
                  </select>
                  {statusBusy === form.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  <Button size="sm" variant="secondary" onClick={() => setViewing(form)}>
                    <Users className="h-4 w-4" /> Submissions
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Edit form" onClick={() => setEditing(form)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Copy link" disabled={!orgSlug} onClick={() => void copyLink(form)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  {orgSlug && (
                    <Button size="icon" variant="ghost" aria-label="Open public form" asChild>
                      <Link to="/$orgName/forms/$formId" params={{ orgName: orgSlug, formId: form.id }}>
                        <ExternalLink className="h-4 w-4" />
                      </Link>
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" aria-label="Duplicate" onClick={() => void duplicate(form)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Confirm
                    label={`Delete "${form.title}"?`}
                    onConfirm={() => {
                      void (async () => {
                        try {
                          await deleteForm(form.id);
                          toast.success("Form deleted");
                          refresh();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Delete failed");
                        }
                      })();
                    }}
                  >
                    <Button size="icon" variant="ghost" aria-label="Delete form">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </Confirm>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function AttachmentPreview({ path, image }: { path: string; image: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      setUrl(await attachmentLink(path));
    } catch {
      toast.error("Attachment unavailable");
    } finally {
      setBusy(false);
    }
  };
  if (url) {
    return image ? (
      <img src={url} alt="Attachment" className="max-h-48 rounded-md border border-border object-contain" />
    ) : (
      <a href={url} target="_blank" rel="noreferrer" className="text-primary underline">
        Open file
      </a>
    );
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileImage className="h-3 w-3" />}
      View
    </Button>
  );
}

function Registrations({
  form,
  rows,
  loading,
  loadError,
  onBack,
  onChanged,
  orgSlug,
}: {
  form: RegistrationForm;
  rows: Registration[];
  loading: boolean;
  loadError: boolean;
  onBack: () => void;
  onChanged: () => void;
  orgSlug: string | null;
}) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => displayFields(form), [form]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.user_email, row.profile?.username, row.profile?.full_name, ...Object.values(row.submission_data || {}).map(answerText), paymentStatusLabel(form, row), row.status]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, q, form]);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const headers = ["SN", ...fields.map((f) => f.label), "Email", "Payment status", "Review status", "Submitted at"];
    const lines = [headers.map(csvCell).join(",")];
    filtered.forEach((row, i) => {
      lines.push(
        [i + 1, ...fields.map((f) => answerText(row.submission_data[f.id])), row.user_email, paymentStatusLabel(form, row), row.status, new Date(row.submitted_at).toISOString()]
          .map(csvCell)
          .join(","),
      );
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${form.title.replace(/[^a-z0-9]+/gi, "-")}-submissions.csv`;
    a.click();
  };

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" /> Back
        </Button>
        <div className="mr-auto min-w-0">
          <h2 className="truncate text-lg font-semibold">{form.title}</h2>
          <p className="text-xs text-muted-foreground">
            {form.event_name || "Submissions"} · {rows.length} total
            {orgSlug ? ` · /${orgSlug}/forms/${form.id}` : ""}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!filtered.length}>
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>

      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, game ID, payment…" className="max-w-md" />

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : loadError ? (
        <p className="text-sm text-destructive">Could not load submissions.</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No submissions match.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">SN</th>
                {fields.map((f) => (
                  <th key={f.id} className="px-3 py-2.5 font-semibold whitespace-nowrap">{f.label}</th>
                ))}
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Payment status</th>
                <th className="px-3 py-2.5 font-semibold">Review</th>
                <th className="px-3 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, index) => {
                const pay = paymentStatusLabel(form, row);
                return (
                  <tr key={row.id} className="border-t border-border align-top hover:bg-muted/20">
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{index + 1}</td>
                    {fields.map((f) => (
                      <td key={f.id} className="max-w-[10rem] px-3 py-2.5">
                        <span className="line-clamp-2 break-words">{answerText(row.submission_data[f.id])}</span>
                      </td>
                    ))}
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={
                          pay.startsWith("Paid")
                            ? "rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-400"
                            : pay === "Unpaid"
                              ? "rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-400"
                              : "text-xs text-muted-foreground"
                        }
                      >
                        {pay}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{row.status}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="secondary" disabled={busy || row.status === "approved"} onClick={() => void act(() => setRegistrationStatus(row.id, "approved"), "Approved")}>
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busy || row.status === "rejected"} onClick={() => void act(() => setRegistrationStatus(row.id, "rejected"), "Rejected")}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void downloadEntryPng({
                              form,
                              row,
                              sn: index + 1,
                              logoUrl: form.organizer?.logo_url || form.cover_image || null,
                            }).then(
                              () => toast.success("PNG downloaded"),
                              (e) => toast.error(e instanceof Error ? e.message : "PNG failed"),
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" /> PNG
                        </Button>
                        <Confirm label="Delete this submission?" onConfirm={() => void act(() => deleteRegistration(row.id), "Deleted")}>
                          <Button size="icon" variant="ghost" aria-label="Delete">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </Confirm>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && (
        <details className="rounded-xl border border-border bg-card p-3 text-sm">
          <summary className="cursor-pointer font-medium">Attachment / payment screenshots</summary>
          <div className="mt-3 space-y-3">
            {filtered.map((row, index) => {
              const imgs = form.fields.filter((f) => f.field_type === "image" || f.field_type === "file");
              if (!imgs.length) return null;
              return (
                <div key={row.id} className="border-t border-border pt-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    #{index + 1} · {primaryName(form, row)} · {paymentStatusLabel(form, row)}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {imgs.map((f) => {
                      const v = row.submission_data[f.id];
                      if (!v || typeof v !== "string") return null;
                      return (
                        <div key={f.id}>
                          <p className="mb-1 text-[11px] text-muted-foreground">{f.label}</p>
                          <AttachmentPreview path={v} image={f.field_type === "image"} />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
