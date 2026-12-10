import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft, Check, Copy, Download, FileImage, Loader2, Pencil, Plus, Trash2, Users, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  attachmentLink, deleteForm, deleteRegistration, listOrganizerForms, listRegistrations,
  setRegistrationStatus, setPaymentStatus, adminInsertSubmission, type Registration,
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

function paymentStatusLabel(_form: RegistrationForm, row: Registration): "Paid" | "Unpaid" {
  return row.payment_status === "paid" ? "Paid" : "Unpaid";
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

function fieldByLabel(form: RegistrationForm, re: RegExp): FormField | undefined {
  return form.fields.find((f) => re.test(f.label));
}

async function downloadFullTableImage(opts: {
  form: RegistrationForm;
  rows: Registration[];
  organizerName?: string;
  format: "png" | "jpeg";
}) {
  const { form, rows, organizerName, format } = opts;
  const fields = displayFields(form).slice(0, 5);
  const rowH = 34;
  const headerH = 110;
  const w = 1100;
  const h = Math.min(headerH + 36 + (rows.length + 1) * rowH + 24, 16000);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 22px system-ui,sans-serif";
  ctx.fillText((organizerName || "Organizer").slice(0, 40), 24, 34);
  ctx.font = "bold 18px system-ui,sans-serif";
  ctx.fillText((form.event_name || form.title).slice(0, 55), 24, 60);
  ctx.font = "13px system-ui,sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(`${form.title} · ${rows.length} participants · ${new Date().toLocaleString()}`, 24, 84);
  const cols = ["SN", "Player", "In-game", "Game ID", ...fields.map((f) => f.label.slice(0, 16)), "Payment"];
  const colW = [44, 160, 120, 110, ...fields.map(() => 110), 90];
  let y = headerH;
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(16, y - 6, w - 32, rowH);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 11px system-ui,sans-serif";
  let x = 24;
  cols.forEach((label, i) => {
    ctx.fillText(label, x, y + 16);
    x += colW[i] || 100;
  });
  y += rowH;
  const ignF = fieldByLabel(form, /in[- ]?game|ign/i);
  const gidF = fieldByLabel(form, /game\s*id|\buid\b/i);
  ctx.font = "12px system-ui,sans-serif";
  rows.forEach((row, idx) => {
    if (y > h - rowH) return;
    ctx.fillStyle = idx % 2 === 0 ? "#0f172a" : "#111827";
    ctx.fillRect(16, y - 6, w - 32, rowH);
    const pay = paymentStatusLabel(form, row);
    const cells = [
      String(idx + 1),
      primaryName(form, row).slice(0, 24),
      ignF ? answerText(row.submission_data[ignF.id]).slice(0, 18) : "—",
      gidF ? answerText(row.submission_data[gidF.id]).slice(0, 16) : "—",
      ...fields.map((f) => answerText(row.submission_data[f.id]).slice(0, 16)),
      pay,
    ];
    x = 24;
    cells.forEach((c, i) => {
      ctx.fillStyle = i === cells.length - 1 && c === "Paid" ? "#34d399" : "#cbd5e1";
      ctx.fillText(c, x, y + 16);
      x += colW[i] || 100;
    });
    y += rowH;
  });
  const a = document.createElement("a");
  a.href = canvas.toDataURL(format === "jpeg" ? "image/jpeg" : "image/png", 0.92);
  a.download = `${form.title.replace(/[^a-z0-9]+/gi, "-")}-participants.${format === "jpeg" ? "jpg" : "png"}`;
  a.click();
}

function AttachmentPreview({ path, image }: { path: string; image: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      const signed = await attachmentLink(path);
      setUrl(signed);
      if (image) setLightbox(true);
      else window.open(signed, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Attachment unavailable");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {url && image ? (
        <button type="button" onClick={() => setLightbox(true)} className="block">
          <img src={url} alt="" className="max-h-40 rounded-md border border-border object-contain" />
        </button>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileImage className="h-3 w-3" />}
          View
        </Button>
      )}
      {lightbox && url && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4" onClick={() => setLightbox(false)}>
          <img src={url} alt="" className="max-h-[90vh] max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  );
}

export function FormsPanel({ organizerId, orgSlug }: { organizerId: string | null; orgSlug: string | null }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RegistrationForm | null>(null);
  const [viewing, setViewing] = useState<RegistrationForm | null>(null);

  const forms = useQuery({
    queryKey: ["organizer_forms", organizerId],
    enabled: !!organizerId,
    queryFn: () => listOrganizerForms(organizerId!),
  });

  const registrations = useQuery({
    queryKey: ["form_regs", viewing?.id],
    enabled: !!viewing?.id,
    queryFn: () => listRegistrations([viewing!.id]),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["organizer_forms", organizerId] });
    void queryClient.invalidateQueries({ queryKey: ["form_regs"] });
    void queryClient.invalidateQueries({ queryKey: ["active_forms"] });
  };

  if (!organizerId) {
    return <p className="text-sm text-muted-foreground">Select an organizer to manage forms.</p>;
  }

  if (creating || editing) {
    return (
      <FormBuilder
        organizerId={organizerId}
        initialForm={editing ?? undefined}
        onCancel={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          setCreating(false);
          setEditing(null);
          refresh();
          toast.success("Form saved");
        }}
      />
    );
  }

  if (viewing) {
    return (
      <Registrations
        form={viewing}
        rows={registrations.data ?? []}
        loading={registrations.isPending}
        loadError={registrations.isError}
        onBack={() => setViewing(null)}
        onChanged={refresh}
        orgSlug={orgSlug}
      />
    );
  }

  const all = forms.data ?? [];
  const shown = filter === "all" ? all : all.filter((form) => form.status === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">Registration forms</h2>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New form
        </Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {(["all", "active", "draft", "closed"] as Filter[]).map((k) => (
          <Button key={k} size="sm" variant={filter === k ? "default" : "ghost"} className="capitalize" onClick={() => setFilter(k)}>
            {k}
          </Button>
        ))}
      </div>
      {forms.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : forms.isError ? (
        <p className="text-sm text-destructive">Could not load forms.</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-border px-4 py-8 text-center text-sm text-muted-foreground">
          No forms yet. Create one to start collecting registrations.
        </p>
      ) : (
        <div className="space-y-3">
          {shown.map((form) => (
            <div key={form.id} className="space-y-3 rounded-xl border border-border bg-card/40 p-3">
              <div className="min-w-0">
                <p className="break-words text-base font-semibold leading-snug">{form.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="capitalize">{form.status}</span>
                  {" · "}
                  {form.registration_count ?? 0}
                  {form.max_registrations != null ? ` / ${form.max_registrations}` : ""} entries
                </p>
                {orgSlug ? (
                  <p className="mt-1 break-all font-mono text-[11px] text-sky-400/90">
                    neparena.xyz/{orgSlug}/forms/{form.id}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!orgSlug}
                  onClick={() => {
                    if (!orgSlug) return;
                    const url = `https://neparena.xyz/${orgSlug}/forms/${form.id}`;
                    void navigator.clipboard.writeText(url).then(
                      () => toast.success("Form link copied"),
                      () => toast.message(url),
                    );
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy link
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setViewing(form)}>
                  <Users className="h-3.5 w-3.5" /> Participants
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(form)} title="Edit form">
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                <Confirm
                  label="Delete this form and all submissions?"
                  onConfirm={() =>
                    void (async () => {
                      try {
                        await deleteForm(form.id);
                        toast.success("Deleted");
                        refresh();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Delete failed");
                      }
                    })()
                  }
                >
                  <Button size="sm" variant="ghost">
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </Confirm>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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
  const [payFilter, setPayFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [selected, setSelected] = useState<Registration | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualEmail, setManualEmail] = useState("");
  const [manualAnswers, setManualAnswers] = useState<Record<string, string>>({});
  const [manualPay, setManualPay] = useState<"unpaid" | "paid">("unpaid");
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => displayFields(form), [form]);

  const filtered = useMemo(() => {
    let list = rows;
    if (payFilter === "paid") list = list.filter((r) => r.payment_status === "paid");
    if (payFilter === "unpaid") list = list.filter((r) => r.payment_status !== "paid");
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((row) =>
      [row.user_email, row.profile?.username, row.profile?.full_name, primaryName(form, row), paymentStatusLabel(form, row)]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, q, form, payFilter]);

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
    const headers = ["SN", "Player", "Email", ...fields.map((f) => f.label), "Payment", "Submitted"];
    const lines = [headers.map(csvCell).join(",")];
    filtered.forEach((row, i) => {
      lines.push(
        [i + 1, primaryName(form, row), row.user_email, ...fields.map((f) => answerText(row.submission_data[f.id])), paymentStatusLabel(form, row), new Date(row.submitted_at).toISOString()]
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
            {rows.length} submissions
            {orgSlug ? ` · /${orgSlug}/forms/${form.id}` : ""}
          </p>
        </div>
        <Button size="sm" onClick={() => setManualOpen(true)}>
          <Plus className="h-4 w-4" /> Add Player
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/30 p-2.5">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Export table</span>
        <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-500" disabled={!filtered.length} onClick={() => void downloadFullTableImage({ form, rows: filtered, format: "png" }).catch((e) => toast.error(e instanceof Error ? e.message : "PNG download failed"))}>
          <Download className="h-4 w-4" /> Download PNG
        </Button>
        <Button size="sm" variant="secondary" disabled={!filtered.length} onClick={() => void downloadFullTableImage({ form, rows: filtered, format: "jpeg" }).catch((e) => toast.error(e instanceof Error ? e.message : "JPG download failed"))}>
          <Download className="h-4 w-4" /> Download JPG
        </Button>
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={!filtered.length}>
          <Download className="h-4 w-4" /> CSV
        </Button>
        {!filtered.length ? (
          <span className="text-xs text-muted-foreground">No rows to export yet</span>
        ) : (
          <span className="text-xs text-muted-foreground">{filtered.length} row(s)</span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, payment…" className="max-w-md" />
        {(["all", "paid", "unpaid"] as const).map((k) => (
          <Button key={k} size="sm" variant={payFilter === k ? "default" : "ghost"} className="capitalize" onClick={() => setPayFilter(k)}>
            {k}
          </Button>
        ))}
      </div>

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : loadError ? (
        <p className="text-sm text-destructive">Could not load submissions.</p>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-border px-4 py-8 text-center text-sm text-muted-foreground">Users are yet to submit.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">SN</th>
                <th className="px-3 py-2.5 font-semibold">Profile</th>
                <th className="px-3 py-2.5 font-semibold">Player</th>
                {fields.slice(0, 4).map((f) => (
                  <th key={f.id} className="px-3 py-2.5 font-semibold whitespace-nowrap">{f.label}</th>
                ))}
                <th className="px-3 py-2.5 font-semibold">Email</th>
                <th className="px-3 py-2.5 font-semibold">Payment</th>
                <th className="px-3 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, index) => {
                const pay = paymentStatusLabel(form, row);
                const name = primaryName(form, row);
                return (
                  <tr key={row.id} className="cursor-pointer border-t border-border align-middle hover:bg-muted/30" onClick={() => setSelected(row)}>
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{index + 1}</td>
                    <td className="px-3 py-2.5">
                      {row.profile?.avatar_url ? (
                        <img src={row.profile.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">{name.slice(0, 2).toUpperCase()}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-medium">{name}</td>
                    {fields.slice(0, 4).map((f) => (
                      <td key={f.id} className="max-w-[9rem] truncate px-3 py-2.5">{answerText(row.submission_data[f.id])}</td>
                    ))}
                    <td className="max-w-[10rem] truncate px-3 py-2.5 text-xs text-muted-foreground">{row.user_email}</td>
                    <td className="px-3 py-2.5">
                      <span className={pay === "Paid" ? "rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400" : "rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400"}>{pay}</span>
                    </td>
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(() => setPaymentStatus(row.id, pay === "Paid" ? "unpaid" : "paid"), pay === "Paid" ? "Marked Unpaid" : "Marked Paid")}>
                          {pay === "Paid" ? "Unpaid" : "Paid"}
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy || row.status === "approved"} onClick={() => void act(() => setRegistrationStatus(row.id, "approved"), "Approved")}>
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Confirm label="Delete this submission?" onConfirm={() => void act(() => deleteRegistration(row.id), "Deleted")}>
                          <Button size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5" /></Button>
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

      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={() => setSelected(null)}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">{primaryName(form, selected)}</h3>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">{selected.user_email} · {new Date(selected.submitted_at).toLocaleString()}</p>
            <div className="mb-3 flex flex-wrap gap-2">
              <span className="rounded-full border px-2 py-0.5 text-xs font-semibold">{paymentStatusLabel(form, selected)}</span>
              <span className="rounded-full border px-2 py-0.5 text-xs uppercase">{selected.status}</span>
              <Button size="sm" disabled={busy} onClick={() => void act(() => setPaymentStatus(selected.id, paymentStatusLabel(form, selected) === "Paid" ? "unpaid" : "paid"), "Payment updated")}>Toggle Paid / Unpaid</Button>
            </div>
            <dl className="space-y-2 text-sm">
              {form.fields.filter((f) => f.visible && !["heading", "info"].includes(f.field_type)).map((f) => {
                const v = selected.submission_data[f.id];
                if (f.field_type === "image" || f.field_type === "file") {
                  if (!v || typeof v !== "string") return null;
                  return (<div key={f.id}><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="mt-1"><AttachmentPreview path={v} image={f.field_type === "image"} /></dd></div>);
                }
                return (<div key={f.id} className="flex justify-between gap-3 border-b border-border/50 py-1.5"><dt className="text-muted-foreground">{f.label}</dt><dd className="text-right font-medium">{answerText(v)}</dd></div>);
              })}
            </dl>
            <Button className="mt-4 w-full" variant="secondary" onClick={() => setSelected(null)}>Back to Participants List</Button>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={() => setManualOpen(false)}>
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-semibold">Add Player Manually</h3>
            <label className="mb-1 block text-xs font-medium">Email *</label>
            <Input className="mb-3" type="email" value={manualEmail} onChange={(e) => setManualEmail(e.target.value)} required />
            {fields.map((f) => (
              <div key={f.id} className="mb-2">
                <label className="mb-1 block text-xs font-medium">{f.label}</label>
                <Input value={manualAnswers[f.id] || ""} onChange={(e) => setManualAnswers((prev) => ({ ...prev, [f.id]: e.target.value }))} />
              </div>
            ))}
            <div className="mb-3 flex gap-2">
              <Button size="sm" variant={manualPay === "unpaid" ? "default" : "outline"} onClick={() => setManualPay("unpaid")}>Unpaid</Button>
              <Button size="sm" variant={manualPay === "paid" ? "default" : "outline"} onClick={() => setManualPay("paid")}>Paid</Button>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setManualOpen(false)}>Cancel</Button>
              <Button className="flex-1" disabled={busy || !manualEmail.trim()} onClick={() => void act(async () => {
                await adminInsertSubmission(form.id, manualEmail.trim(), manualAnswers, manualPay);
                setManualOpen(false);
                setManualEmail("");
                setManualAnswers({});
              }, "Player added")}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
