import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft, Check, Copy, Download, FileImage, FileText, Loader2, MessageCircle, Pencil, Plus, Search,
  Trash2, Users, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  attachmentLink, deleteForm, deleteRegistration, listOrganizerForms, listRegistrations,
  setRegistrationStatus, setPaymentStatus, adminInsertSubmission, waitlistCount, type Registration,
} from "@/lib/forms";
import { absoluteUrl, formShareText, whatsappShareUrl } from "@/lib/share";
import type { FormField, RegistrationForm } from "@/lib/forms-schema";
import { FormBuilder } from "./FormBuilder";
import { downloadSubmissionsPdf } from "@/lib/pdf-export";
import { getOrCreateDm } from "@/lib/dm";
import { handleError, sanitizeEmail } from "@/lib/security";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { supabase } from "@/lib/supabase";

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

function paymentStatusLabel(_form: RegistrationForm, row: Registration): "Paid" | "Pending" {
  return row.payment_status === "paid" ? "Paid" : "Pending";
}

function answerText(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}

function primaryName(form: RegistrationForm, row: Registration): string {
  // Prefer the in-game name the player actually entered, then full name,
  // then their platform profile — never a generic "Player N" placeholder.
  const ignField = form.fields.find((f) => /in[- ]?game|\bign\b/i.test(f.label));
  if (ignField && row.submission_data[ignField.id]) return answerText(row.submission_data[ignField.id]);
  const nameField = form.fields.find((f) => /full\s*name|display\s*name|^name$/i.test(f.label));
  if (nameField && row.submission_data[nameField.id]) return answerText(row.submission_data[nameField.id]);
  return row.profile?.full_name || row.profile?.username || row.user_email || "Player";
}

function gameIdText(form: RegistrationForm, row: Registration): string | null {
  const idField = form.fields.find((f) => /game\s?id|\buid\b|player\s?id/i.test(f.label));
  if (!idField) return null;
  const v = answerText(row.submission_data[idField.id]);
  return v === "—" ? null : v;
}

function fieldByLabel(form: RegistrationForm, re: RegExp): FormField | undefined {
  return form.fields.find((f) => re.test(f.label));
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

const PAYMENT_PROOF_RE = /payment|screenshot|\bss\b|slip|esewa|khalti|receipt|qr/i;

function paymentProofPath(form: RegistrationForm, row: Registration): string | null {
  const paymentFields = form.fields.filter(
    (f) => (f.field_type === "image" || f.field_type === "file") && PAYMENT_PROOF_RE.test(`${f.label} ${f.description || ""}`),
  );
  const candidates = paymentFields.length
    ? paymentFields
    : form.fields.filter((f) => f.field_type === "image" || f.field_type === "file");
  for (const f of candidates) {
    const v = row.submission_data[f.id];
    if (typeof v === "string" && v) return v;
  }
  return null;
}

function ProofThumb({ path, onOpen }: { path: string; onOpen: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void attachmentLink(path)
      .then((u) => {
        if (!cancelled) setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (!url) {
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-muted" aria-label="Payment screenshot loading">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="block overflow-hidden rounded-lg ring-1 ring-border transition hover:ring-2 hover:ring-sky-400"
      aria-label="View payment screenshot"
      title="View payment screenshot"
    >
      <img src={url} alt="Payment screenshot" className="h-8 w-8 object-cover" loading="lazy" />
    </button>
  );
}

export function WhatsAppFormShareButton({ form, orgSlug, size = "sm" }: { form: RegistrationForm; orgSlug?: string | null; size?: "sm" | "default" }) {
  const slug = orgSlug || "";
  const url = absoluteUrl(`/${slug}/forms/${form.id}`);
  return (
    <Button asChild size={size} variant="outline" className="text-emerald-700 hover:text-emerald-600 dark:text-emerald-300">
      <a href={whatsappShareUrl(formShareText(form.title, url, Number(form.registration_fee || 0)))} target="_blank" rel="noopener noreferrer">
        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
      </a>
    </Button>
  );
}

export function FormsPanel({
  organizerId,
  orgSlug,
  organizerName,
  organizerLogo,
}: {
  organizerId: string | null;
  orgSlug: string | null;
  organizerName?: string | null;
  organizerLogo?: string | null;
}) {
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

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["organizer_forms", organizerId] });
    void queryClient.invalidateQueries({ queryKey: ["form_regs"] });
    void queryClient.invalidateQueries({ queryKey: ["active_forms"] });
  }, [organizerId, queryClient]);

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
        organizerName={organizerName}
        organizerLogo={organizerLogo}
      />
    );
  }

  const all = forms.data ?? [];
  const shown = filter === "all" ? all : all.filter((form) => form.status === filter);

  return (
    <ErrorBoundary
      fallback={
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-8 text-center text-foreground">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-muted-foreground">The forms panel encountered an error. Please refresh the page and try again.</p>
        </div>
      }
    >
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
                    <p className="mt-1 break-all font-mono text-[11px] text-sky-600 dark:text-sky-400">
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
                  <WhatsAppFormShareButton form={form} orgSlug={orgSlug} />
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
                          toast.error(handleError(e, "FormsPanel.deleteForm"));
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
    </ErrorBoundary>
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
  organizerName,
  organizerLogo,
}: {
  form: RegistrationForm;
  rows: Registration[];
  loading: boolean;
  loadError: boolean;
  onBack: () => void;
  onChanged: () => void;
  orgSlug: string | null;
  organizerName?: string | null;
  organizerLogo?: string | null;
}) {
  const [q, setQ] = useState("");
  const [payFilter, setPayFilter] = useState<"all" | "paid" | "pending">("all");
  const [proofFilter, setProofFilter] = useState<"all" | "proof" | "noproof">("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [waitlistN, setWaitlistN] = useState<number | null>(null);
  const [sort, setSort] = useState<"newest" | "oldest" | "name" | "payment">("newest");
  const [selected, setSelected] = useState<Registration | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualEmail, setManualEmail] = useState("");
  const [manualAnswers, setManualAnswers] = useState<Record<string, string>>({});
  const [manualPay, setManualPay] = useState<"pending" | "paid">("pending");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const navigate = useNavigate();
  const fields = useMemo(() => displayFields(form), [form]);

  // Live updates: new / edited submissions appear without a manual refresh.
  useEffect(() => {
    const channel = supabase
      .channel(`form-subs-${form.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "form_submissions", filter: `form_id=eq.${form.id}` },
        () => onChanged(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [form.id, onChanged]);

  // Waitlist count (organizer staff read via RLS; null when table/policy unavailable).
  useEffect(() => {
    let cancelled = false;
    void waitlistCount(form.id).then((n) => {
      if (!cancelled) setWaitlistN(n);
    });
    return () => {
      cancelled = true;
    };
  }, [form.id]);

  const filtered = useMemo(() => {
    let list = rows;
    if (payFilter === "paid") list = list.filter((r) => r.payment_status === "paid");
    if (payFilter === "pending") list = list.filter((r) => r.payment_status !== "paid");
    if (proofFilter === "proof") list = list.filter((r) => paymentProofPath(form, r));
    if (proofFilter === "noproof") list = list.filter((r) => !paymentProofPath(form, r));
    const needle = q.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) =>
        [
          row.user_email,
          row.profile?.username,
          row.profile?.full_name,
          primaryName(form, row),
          paymentStatusLabel(form, row),
          ...fields.map((f) => answerText(row.submission_data[f.id])),
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      );
    }
    const sorted = [...list];
    if (sort === "newest") sorted.sort((a, b) => +new Date(b.submitted_at) - +new Date(a.submitted_at));
    if (sort === "oldest") sorted.sort((a, b) => +new Date(a.submitted_at) - +new Date(b.submitted_at));
    if (sort === "name") sorted.sort((a, b) => primaryName(form, a).localeCompare(primaryName(form, b)));
    if (sort === "payment") {
      sorted.sort((a, b) => {
        const rank = (r: Registration) => (r.payment_status === "paid" ? 0 : 1);
        return rank(a) - rank(b);
      });
    }
    return sorted;
  }, [rows, q, form, payFilter, proofFilter, sort, fields]);

  const paidCount = rows.filter((r) => r.payment_status === "paid").length;
  const pendingCount = rows.length - paidCount;
  const proofCount = rows.filter((r) => paymentProofPath(form, r)).length;
  const fee = Number(form.registration_fee || 0);
  const collected = fee > 0 ? paidCount * fee : 0;

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulkSetPayment = (status: "paid" | "pending") =>
    act(async () => {
      for (const id of selectedIds) {
        await setPaymentStatus(id, status);
      }
      setSelectedIds(new Set());
    }, `${selectedIds.size} submission(s) marked ${status === "paid" ? "Paid" : "Pending"}`);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
    } catch (e) {
      toast.error(handleError(e, "FormsPanel.act"));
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

  const exportPdf = async () => {
    setExporting(true);
    try {
      await downloadSubmissionsPdf({
        form,
        rows: filtered,
        organizerName: organizerName ?? undefined,
        organizerLogo,
      });
      toast.success("PDF exported");
    } catch (e) {
      toast.error(handleError(e, "FormsPanel.exportPdf"));
    } finally {
      setExporting(false);
    }
  };

  const togglePayment = (row: Registration) =>
    act(
      () => setPaymentStatus(row.id, paymentStatusLabel(form, row) === "Paid" ? "pending" : "paid"),
      paymentStatusLabel(form, row) === "Paid" ? "Marked Pending" : "Marked Paid",
    );

  return (
    <ErrorBoundary
      fallback={
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-8 text-center text-foreground">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-muted-foreground">The participants list encountered an error. Please go back and try again.</p>
          <Button variant="outline" className="mt-4" onClick={onBack}>Back to forms</Button>
        </div>
      }
    >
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
          <WhatsAppFormShareButton form={form} orgSlug={orgSlug} />
          <Button size="sm" onClick={() => setManualOpen(true)}>
            <Plus className="h-4 w-4" /> Add Player
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/30 p-2.5">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Export</span>
          <Button
            size="sm"
            className="btn-primary-high-contrast"
            disabled={!filtered.length || exporting}
            onClick={() => void exportPdf()}
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
            Download PDF
          </Button>
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={!filtered.length}>
            <Download className="h-4 w-4" /> CSV
          </Button>
          <span className="text-xs text-muted-foreground">
            {filtered.length} row(s) · {paidCount} paid · {pendingCount} pending · {proofCount} with payment screenshot
            {fee > 0 ? ` · Collected NPR ${collected.toLocaleString()}` : ""}
            {waitlistN !== null && waitlistN > 0 ? ` · ${waitlistN} on waitlist` : ""}
          </span>
        </div>

        {selectedIds.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-2.5">
            <span className="text-xs font-semibold">{selectedIds.size} selected</span>
            <Button size="sm" disabled={busy} onClick={() => void bulkSetPayment("paid")}>Mark Paid</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void bulkSetPayment("pending")}>Mark Pending</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>Clear</Button>
          </div>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, email, answers…"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", "pending", "paid"] as const).map((k) => (
              <Button key={k} size="sm" variant={payFilter === k ? "default" : "ghost"} className="capitalize" onClick={() => setPayFilter(k)}>
                {k}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Payment screenshot filter">
            {([
              ["all", "All screenshots"],
              ["proof", "With screenshot"],
              ["noproof", "No screenshot"],
            ] as const).map(([k, label]) => (
              <Button key={k} size="sm" variant={proofFilter === k ? "secondary" : "ghost"} onClick={() => setProofFilter(k)}>
                {label}
              </Button>
            ))}
          </div>
          <Select value={sort} onValueChange={(v) => setSort(v as typeof sort)}>
            <SelectTrigger className="h-9 w-full sm:w-[168px]">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="name">Name A–Z</SelectItem>
              <SelectItem value="payment">Paid first</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-8 text-center">
            <p className="text-sm font-medium text-destructive">Could not load submissions.</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={onChanged}>Retry</Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            {rows.length === 0 ? "Users are yet to submit." : "No submissions match your filters."}
          </p>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
              <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                <thead className="sticky top-0 bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">Player</th>
                    {fields.slice(0, 3).map((f) => (
                      <th key={f.id} className="whitespace-nowrap px-3 py-2.5 font-semibold">{f.label}</th>
                    ))}
                    <th className="px-3 py-2.5 font-semibold">Email</th>
                    <th className="px-3 py-2.5 font-semibold">Pay SS</th>
                    <th className="px-3 py-2.5 font-semibold">Payment</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row, index) => {
                    const pay = paymentStatusLabel(form, row);
                    const name = primaryName(form, row);
                    return (
                      <tr
                        key={row.id}
                        className="cursor-pointer border-t border-border align-middle transition hover:bg-muted/30"
                        onClick={() => setSelected(row)}
                      >
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(row.id)}
                            onChange={() => toggleSelect(row.id)}
                            aria-label={`Select ${name}`}
                            className="h-4 w-4 cursor-pointer rounded accent-sky-500"
                          />
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{index + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            {row.profile?.avatar_url ? (
                              <img src={row.profile.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" loading="lazy" />
                            ) : (
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">{name.slice(0, 2).toUpperCase()}</span>
                            )}
                            <span className="min-w-0">
                              <span className="block max-w-[11rem] truncate font-medium">{name}</span>
                              {gameIdText(form, row) ? (
                                <span className="block max-w-[11rem] truncate text-[11px] text-muted-foreground">
                                  ID: {gameIdText(form, row)}
                                </span>
                              ) : null}
                            </span>
                          </div>
                        </td>
                        {fields.slice(0, 3).map((f) => (
                          <td key={f.id} className="max-w-[10rem] truncate px-3 py-2.5">{answerText(row.submission_data[f.id])}</td>
                        ))}
                        <td className="max-w-[11rem] truncate px-3 py-2.5 text-xs text-muted-foreground">{row.user_email}</td>
                        <td className="px-3 py-2.5">
                          {paymentProofPath(form, row) ? (
                            <ProofThumb path={paymentProofPath(form, row)!} onOpen={() => setSelected(row)} />
                          ) : (
                            <span className="text-[11px] text-muted-foreground">No SS</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <PaymentBadge pay={pay} />
                        </td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant={pay === "Paid" ? "outline" : "secondary"} disabled={busy} onClick={() => void togglePayment(row)}>
                              {pay === "Paid" ? "Pending" : "Paid"}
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

            {/* Mobile cards */}
            <div className="space-y-2 md:hidden">
              {filtered.map((row, index) => {
                const pay = paymentStatusLabel(form, row);
                const name = primaryName(form, row);
                return (
                  <div
                    key={row.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected(row)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setSelected(row);
                    }}
                    className="w-full cursor-pointer rounded-2xl border border-border bg-card p-3 text-left transition active:scale-[0.99]"
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.id)}
                        onChange={() => toggleSelect(row.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${name}`}
                        className="mt-2.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-sky-500"
                      />
                      {row.profile?.avatar_url ? (
                        <img src={row.profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" loading="lazy" />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{name.slice(0, 2).toUpperCase()}</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-semibold">{index + 1}. {name}</p>
                          <PaymentBadge pay={pay} />
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground">{row.user_email}</p>
                        {gameIdText(form, row) ? (
                          <p className="truncate text-[11px] font-medium text-muted-foreground">Game ID: {gameIdText(form, row)}</p>
                        ) : null}
                        <p className="mt-1 truncate text-[11px] text-muted-foreground">
                          {new Date(row.submitted_at).toLocaleString()}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                          Tap for full details → {paymentProofPath(form, row) ? "· screenshot attached" : "· no screenshot"}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-3" onClick={() => setSelected(null)}>
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-card p-4 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="truncate text-lg font-semibold">{primaryName(form, selected)}</h3>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="mb-3 flex items-center gap-3">
              {selected.profile?.avatar_url ? (
                <img src={selected.profile.avatar_url} alt="" className="h-14 w-14 rounded-full object-cover" />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-sm font-semibold">
                  {primaryName(form, selected).slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">{selected.user_email}</p>
                <p className="text-xs text-muted-foreground">{new Date(selected.submitted_at).toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">In-game: {answerText(selected.submission_data[fieldByLabel(form, /in[- ]?game|ign/i)?.id || ""])}</p>
              </div>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <PaymentBadge pay={paymentStatusLabel(form, selected)} />
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px] uppercase text-muted-foreground">{selected.status}</span>
              <Button size="sm" disabled={busy} onClick={() => void togglePayment(selected)}>
                {paymentStatusLabel(form, selected) === "Paid" ? "Mark as Pending" : "Mark as Paid"}
              </Button>
              {selected.user_id ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void (async () => {
                      try {
                        const convId = await getOrCreateDm(selected.user_id!);
                        if (convId) void navigate({ to: "/messages", search: { c: convId } } as never);
                        else void navigate({ to: "/messages", search: { with: selected.user_id } } as never);
                      } catch {
                        toast.error("Could not open conversation");
                      }
                    })();
                  }}
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Message player
                </Button>
              ) : null}
            </div>
            <dl className="space-y-2 text-sm">
              {form.fields.filter((f) => f.visible && !["heading", "info"].includes(f.field_type)).map((f) => {
                const v = selected.submission_data[f.id];
                if (f.field_type === "image" || f.field_type === "file") {
                  if (!v || typeof v !== "string") return null;
                  return (
                    <div key={f.id} className="rounded-xl border border-border p-2.5">
                      <dt className="text-xs text-muted-foreground">{f.label}</dt>
                      <dd className="mt-2"><AttachmentPreview path={v} image={f.field_type === "image"} /></dd>
                    </div>
                  );
                }
                return (
                  <div key={f.id} className="flex justify-between gap-3 border-b border-border/60 py-1.5">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="max-w-[60%] break-words text-right font-medium">{answerText(v)}</dd>
                  </div>
                );
              })}
            </dl>
            <Button className="mt-4 w-full" variant="secondary" onClick={() => setSelected(null)}>Back to list</Button>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-3" onClick={() => setManualOpen(false)}>
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-card p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-semibold">Add player manually</h3>
            <label className="mb-1 block text-xs font-medium">Email *</label>
            <Input className="mb-3" type="email" value={manualEmail} onChange={(e) => setManualEmail(e.target.value)} required />
            {fields.map((f) => (
              <div key={f.id} className="mb-2">
                <label className="mb-1 block text-xs font-medium">{f.label}</label>
                <Input value={manualAnswers[f.id] || ""} onChange={(e) => setManualAnswers((prev) => ({ ...prev, [f.id]: e.target.value }))} />
              </div>
            ))}
            <p className="mb-1 mt-3 text-xs font-medium">Payment</p>
            <div className="mb-3 flex gap-2">
              <Button size="sm" variant={manualPay === "pending" ? "default" : "outline"} onClick={() => setManualPay("pending")}>Pending</Button>
              <Button size="sm" variant={manualPay === "paid" ? "default" : "outline"} onClick={() => setManualPay("paid")}>Paid</Button>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setManualOpen(false)}>Cancel</Button>
              <Button className="flex-1 btn-primary-high-contrast" disabled={busy || !manualEmail.trim()} onClick={() => void act(async () => {
                const email = sanitizeEmail(manualEmail);
                if (!email) { toast.error("Invalid email address"); return; }
                await adminInsertSubmission(form.id, email, manualAnswers, manualPay);
                setManualOpen(false);
                setManualEmail("");
                setManualAnswers({});
                setManualPay("pending");
              }, "Player added")}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </ErrorBoundary>
  );
}

function PaymentBadge({ pay }: { pay: "Paid" | "Pending" }) {
  return (
    <span
      className={
        pay === "Paid"
          ? "shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
          : "shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
      }
    >
      {pay}
    </span>
  );
}
