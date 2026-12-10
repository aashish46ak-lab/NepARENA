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
import { handleError, sanitizeEmail } from "@/lib/security";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

function isPaymentSsField(field: { field_type: string; label: string; description?: string | null }) {
  if (field.field_type !== "image" && field.field_type !== "file") return false;
  return /payment|screenshot|ss|slip|esewa|khalti|receipt|qr/i.test(
    `${field.label} ${field.description || ""}`,
  );
}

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
  organizerLogo?: string | null;
  format: "png" | "jpeg";
}) {
  const { form, rows, organizerName, organizerLogo, format } = opts;
  
  // Get display fields (excluding heading, info, file, image)
  const allDisplayFields = displayFields(form);
  
  // Identify name and in-game name fields to exclude from custom fields
  const nameField = form.fields.find((f) => /full\s*name|display\s*name|^name$/i.test(f.label));
  const ignField = form.fields.find((f) => /in[- ]?game|ign/i.test(f.label));
  
  // Custom fields = all display fields except name and in-game name
  const customFields = allDisplayFields.filter((f) => 
    f.id !== nameField?.id && f.id !== ignField?.id
  );
  
  const rowH = 38;
  const headerH = 140;
  const w = 1200;
  const h = Math.min(headerH + 40 + (rows.length + 1) * rowH + 30, 16000);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  
  // Force light mode - pure white background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, w, h);
  
  // Draw organizer logo if available
  let logoX = 40;
  let logoY = 30;
  let logoSize = 60;
  if (organizerLogo) {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = organizerLogo;
      });
      if (img.width > 0 && img.height > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(logoX + logoSize/2, logoY + logoSize/2, logoSize/2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, logoX, logoY, logoSize, logoSize);
        ctx.restore();
      }
    } catch {
      // Ignore logo loading errors
    }
  }
  
  // Organizer name
  ctx.fillStyle = "#000000";
  ctx.font = "bold 24px system-ui,sans-serif";
  ctx.fillText((organizerName || "Organizer").slice(0, 50), logoX + logoSize + 20, logoY + 28);
  
  // Tournament name
  ctx.font = "bold 20px system-ui,sans-serif";
  ctx.fillStyle = "#1a1a2e";
  ctx.fillText((form.event_name || form.title).slice(0, 70), logoX + logoSize + 20, logoY + 60);
  
  // Participant count and timestamp
  ctx.font = "14px system-ui,sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText(`${rows.length} participants  •  ${new Date().toLocaleString()}`, logoX + logoSize + 20, logoY + 88);
  
  // Column definitions - deduplicated
  const cols = [
    { key: "sn", label: "S.N", width: 50 },
    { key: "player", label: "Player", width: 220 }, // Avatar + Name combined
    { key: "ign", label: "In-Game Name", width: 180 },
    ...customFields.map((f) => ({ key: f.id, label: f.label, width: 160 })),
    { key: "payment", label: "Payment Status", width: 130 },
  ];
  
  // Calculate total width needed
  const totalColsWidth = cols.reduce((sum, c) => sum + c.width, 0);
  const startX = Math.max(40, (w - totalColsWidth) / 2);
  
  // Header row - soft light blue
  let y = headerH;
  ctx.fillStyle = "#EFF6FF"; // light blue header
  ctx.fillRect(startX - 10, y - 8, totalColsWidth + 20, rowH);
  
  ctx.fillStyle = "#000000";
  ctx.font = "bold 12px system-ui,sans-serif";
  let x = startX;
  cols.forEach((col) => {
    ctx.fillText(col.label, x + 8, y + 16);
    x += col.width;
  });
  
  y += rowH;
  
  // Data rows
  ctx.font = "12px system-ui,sans-serif";
  rows.forEach((row, idx) => {
    if (y > h - rowH - 20) return;
    
    // Zebra striping - white and light blue
    ctx.fillStyle = idx % 2 === 0 ? "#FFFFFF" : "#EFF6FF";
    ctx.fillRect(startX - 10, y - 8, totalColsWidth + 20, rowH);
    
    // Row border
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(startX - 10, y + rowH - 8);
    ctx.lineTo(startX - 10 + totalColsWidth + 20, y + rowH - 8);
    ctx.stroke();
    
    const pay = paymentStatusLabel(form, row);
    const playerName = primaryName(form, row);
    const ignValue = ignField ? answerText(row.submission_data[ignField.id]) : "—";
    
    // Get avatar for player column
    let avatarImg: HTMLImageElement | null = null;
    if (row.profile?.avatar_url) {
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = row.profile!.avatar_url!;
        });
        if (img.width > 0) avatarImg = img;
      } catch {
        // Ignore
      }
    }
    
    x = startX;
    cols.forEach((col, colIdx) => {
      const cellX = x + 8;
      const cellY = y + 16;
      
      if (col.key === "sn") {
        ctx.fillStyle = "#000000";
        ctx.fillText(String(idx + 1), cellX, cellY);
      } else if (col.key === "player") {
        // Draw avatar circle
        const avatarR = 14;
        const avatarCx = cellX + avatarR;
        const avatarCy = y + rowH / 2;
        
        if (avatarImg) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(avatarImg, cellX, avatarCy - avatarR, avatarR * 2, avatarR * 2);
          ctx.restore();
        } else {
          // Draw initials circle
          ctx.fillStyle = "#3B82F6";
          ctx.beginPath();
          ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = "bold 10px system-ui,sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(playerName.slice(0, 2).toUpperCase(), avatarCx, avatarCy + 3);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
        
        // Draw name next to avatar
        ctx.fillStyle = "#000000";
        ctx.font = "12px system-ui,sans-serif";
        ctx.fillText(playerName.slice(0, 28), cellX + avatarR * 2 + 8, cellY);
      } else if (col.key === "ign") {
        ctx.fillStyle = "#000000";
        ctx.fillText(ignValue.slice(0, 22), cellX, cellY);
      } else if (col.key === "payment") {
        ctx.fillStyle = pay === "Paid" ? "#059669" : "#D97706";
        ctx.font = "bold 11px system-ui,sans-serif";
        ctx.fillText(pay, cellX, cellY);
        ctx.font = "12px system-ui,sans-serif";
      } else {
        // Custom field
        const customField = customFields.find((f) => f.id === col.key);
        const value = customField ? answerText(row.submission_data[customField.id]) : "—";
        ctx.fillStyle = "#000000";
        ctx.fillText(value.slice(0, 22), cellX, cellY);
      }
      
      x += col.width;
    });
    
    y += rowH;
  });
  
  // Footer watermark
  ctx.fillStyle = "#94A3B8";
  ctx.font = "10px system-ui,sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Generated by NepARENA", w / 2, h - 15);
  ctx.textAlign = "start";
  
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
    <ErrorBoundary
      fallback={
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-8 text-center text-white">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-slate-300">The forms panel encountered an error. Please refresh the page and try again.</p>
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

  return (
    <ErrorBoundary
      fallback={
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-8 text-center text-white">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-slate-300">The participants list encountered an error. Please go back and try again.</p>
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
          <Button size="sm" onClick={() => setManualOpen(true)}>
            <Plus className="h-4 w-4" /> Add Player
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/30 p-2.5">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Export table</span>
          <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-500" disabled={!filtered.length} onClick={() => void downloadFullTableImage({ form, rows: filtered, format: "png" }).catch((e) => toast.error(handleError(e, "Registrations.downloadPng")))}>
            <Download className="h-4 w-4" /> Download PNG
          </Button>
          <Button size="sm" variant="secondary" disabled={!filtered.length} onClick={() => void downloadFullTableImage({ form, rows: filtered, format: "jpeg" }).catch((e) => toast.error(handleError(e, "Registrations.downloadJpg")))}>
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
            <div className="mb-3 flex items-center gap-3">
              {selected.profile?.avatar_url ? (
                <img src={selected.profile.avatar_url} alt="" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-sm font-semibold">
                  {primaryName(form, selected).slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-xs text-muted-foreground">{selected.user_email} · {new Date(selected.submitted_at).toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">In-game: {answerText(selected.submission_data[fieldByLabel(form, /in[- ]?game|ign/i)?.id || ""])}</p>
              </div>
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              <span className="rounded-full border px-2 py-0.5 text-xs font-semibold">{paymentStatusLabel(form, selected)}</span>
              <span className="rounded-full border px-2 py-0.5 text-xs uppercase">{selected.status}</span>
              <Button size="sm" disabled={busy} onClick={() => void act(() => setPaymentStatus(selected.id, paymentStatusLabel(form, selected) === "Paid" ? "unpaid" : "paid"), "Payment updated")}>Toggle Paid / Unpaid</Button>
            </div>
            <dl className="space-y-2 text-sm">
              {form.fields.filter((f) => f.visible && !["heading", "info"].includes(f.field_type)).map((f) => {
                const v = selected.submission_data[f.id];
                const isPaymentScreenshot = isPaymentSsField(f);
                if (f.field_type === "image" || f.field_type === "file") {
                  if (!v || typeof v !== "string") return null;
                  if (isPaymentScreenshot) {
                    const payStatus = paymentStatusLabel(form, selected);
                    return (
                      <div key={f.id}>
                        <dt className="text-xs text-muted-foreground">{f.label}</dt>
                        <dd className="mt-2">
                          {payStatus === "Paid" ? (
                            <AttachmentPreview path={v} image={true} />
                          ) : (
                            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center text-amber-300">
                              <p className="font-medium">User decided to pay later</p>
                              <p className="text-xs text-amber-400 mt-1">No payment screenshot uploaded (Pay Later selected)</p>
                            </div>
                          )}
                        </dd>
                      </div>
                    );
                  }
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
              <Button className="flex-1 btn-primary-high-contrast" disabled={busy || !manualEmail.trim()} onClick={() => void act(async () => {
                const email = sanitizeEmail(manualEmail);
                if (!email) { toast.error("Invalid email address"); return; }
                await adminInsertSubmission(form.id, email, manualAnswers, manualPay);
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
    </ErrorBoundary>
  );
}
