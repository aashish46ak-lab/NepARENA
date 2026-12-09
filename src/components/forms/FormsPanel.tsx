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
  setRegistrationStatus, setPaymentStatus, type Registration,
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

function paymentStatusLabel(_form: RegistrationForm, row: Registration): "Pending" | "Paid" {
  return row.payment_status === "paid" ? "Paid" : "Pending";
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

function AttachmentPreview({ path, image }: { path: string; image: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const signed = await attachmentLink(path);
      setUrl(signed);
      window.open(signed, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Attachment unavailable");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void open()}>
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileImage className="h-3 w-3" />}
      View
    </Button>
  );
}

export function FormsPanel({ organizerId, orgSlug }: { organizerId: string | null; orgSlug: string | null }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RegistrationForm | null>(null);
  const [viewing, setViewing] = useState<RegistrationForm | null>(null);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);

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
        initial={editing ?? undefined}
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
        <p className="rounded-xl border border-border px-4 py-8 text-center text-sm text-muted-foreground">No forms yet. Create one to start collecting registrations.</p>
      ) : (
        <div className="space-y-3">
          {shown.map((form) => (
            <div key={form.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{form.title}</p>
                <p className="text-xs text-muted-foreground">
                  {form.status} · {form.registration_count ?? 0}
                  {form.max_registrations != null ? ` / ${form.max_registrations}` : ""} entries
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setViewing(form)}>
                <Users className="h-3.5 w-3.5" /> View list
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(form)}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Confirm label="Delete this form and all submissions?" onConfirm={() => void (async () => {
                try {
                  await deleteForm(form.id);
                  toast.success("Deleted");
                  refresh();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Delete failed");
                }
              })()}>
                <Button size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
              </Confirm>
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
  const [payFilter, setPayFilter] = useState<"all" | "pending" | "paid">("all");
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => displayFields(form), [form]);
  const filtered = useMemo(() => {
    let list = rows;
    if (payFilter === "pending") list = list.filter((r) => r.payment_status !== "paid");
    if (payFilter === "paid") list = list.filter((r) => r.payment_status === "paid");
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
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <div className="mr-auto min-w-0">
          <h2 className="truncate text-lg font-semibold">{form.title}</h2>
          <p className="text-xs text-muted-foreground">{rows.length} submissions</p>
        </div>
        <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!filtered.length}>
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="max-w-md" />
        {(["all", "pending", "paid"] as const).map((k) => (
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
        <p className="rounded-xl border border-border px-4 py-8 text-center text-sm text-muted-foreground">No submissions match.</p>
      ) : (
        <div className="space-y-3">
          {filtered.map((row, index) => {
            const pay = paymentStatusLabel(form, row);
            const name = primaryName(form, row);
            return (
              <article key={row.id} className="rounded-xl border border-border bg-card/40 p-3">
                <div className="mb-2 flex items-center gap-2">
                  {row.profile?.avatar_url ? (
                    <img src={row.profile.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold">{name.slice(0, 2).toUpperCase()}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">#{index + 1} · {name}</p>
                    <p className="truncate text-xs text-muted-foreground">{row.user_email}</p>
                  </div>
                  <span className={pay === "Paid" ? "rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400" : "rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400"}>
                    {pay}
                  </span>
                </div>
                <dl className="mb-2 space-y-1 text-xs">
                  {fields.slice(0, 6).map((f) => (
                    <div key={f.id} className="flex gap-2">
                      <dt className="w-24 shrink-0 text-muted-foreground">{f.label}</dt>
                      <dd className="min-w-0 break-words">{answerText(row.submission_data[f.id])}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-1.5">
                  {pay !== "Paid" ? (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(() => setPaymentStatus(row.id, "paid"), "Marked Paid")}>
                      Mark Paid
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => setPaymentStatus(row.id, "pending"), "Marked Pending")}>
                      Undo Paid
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" disabled={busy || row.status === "approved"} onClick={() => void act(() => setRegistrationStatus(row.id, "approved"), "Approved")}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
