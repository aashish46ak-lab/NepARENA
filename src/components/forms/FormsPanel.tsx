import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Copy, Download, ExternalLink, Pencil, Plus, Trash2, Users, Check, X, ArrowLeft, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { emptyForm, type RegistrationForm } from "@/lib/forms-schema";
import { attachmentLink, deleteForm, deleteRegistration, listOrganizerForms, listRegistrations, saveForm, setRegistrationStatus, type Registration } from "@/lib/forms";
import { FormBuilder } from "./FormBuilder";

type Filter = "all" | "active" | "draft" | "closed";

function Confirm({ label, onConfirm, children }: { label: string; onConfirm: () => void; children: React.ReactNode }) {
  return <AlertDialog><AlertDialogTrigger asChild>{children}</AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{label}</AlertDialogTitle><AlertDialogDescription>This cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}

function csvCell(v: unknown) { const s = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v); return `"${s.replace(/"/g, '""')}"`; }

export function FormsPanel({ organizerId, orgSlug }: { organizerId: string | null; orgSlug: string | null }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<RegistrationForm | null>(null);
  const [viewing, setViewing] = useState<RegistrationForm | null>(null);
  const forms = useQuery({ queryKey: ["org_forms", organizerId], enabled: !!organizerId, queryFn: () => listOrganizerForms(organizerId!) });
  const formIds = (forms.data ?? []).map(f => f.id);
  const regs = useQuery({ queryKey: ["org_form_regs", organizerId, formIds.join(",")], enabled: formIds.length > 0, queryFn: () => listRegistrations(formIds) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["org_forms", organizerId] }); void qc.invalidateQueries({ queryKey: ["org_form_regs"] }); void qc.invalidateQueries({ queryKey: ["active_forms"] }); };

  if (!organizerId) return <p className="text-sm text-muted-foreground">Select an organizer to manage forms.</p>;
  if (editing) return <FormBuilder initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />;
  if (viewing) return <Registrations form={viewing} rows={(regs.data ?? []).filter(r => r.form_id === viewing.id)} onBack={() => setViewing(null)} onChanged={refresh} />;

  const all = forms.data ?? [];
  const shown = filter === "all" ? all : all.filter(f => f.status === filter);
  const link = (f: RegistrationForm) => `${window.location.origin}/${orgSlug}/forms/${f.id}`;
  const duplicate = async (f: RegistrationForm) => {
    try { await saveForm({ ...f, id: crypto.randomUUID(), title: `${f.title} (copy)`.slice(0, 150), status: "draft", fields: f.fields.map(x => ({ ...x, id: crypto.randomUUID() })) }); toast.success("Form duplicated"); refresh(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Duplicate failed"); }
  };
  const stats = [["All Forms", all.length], ["Active", all.filter(f => f.status === "active").length], ["Drafts", all.filter(f => f.status === "draft").length], ["Closed", all.filter(f => f.status === "closed").length], ["Registrations", regs.data?.length ?? 0]] as const;

  return <div className="space-y-6 min-w-0">
    <div className="flex flex-wrap items-center gap-3"><h2 className="mr-auto text-lg font-semibold">Forms</h2><Button onClick={() => setEditing(emptyForm(organizerId))}><Plus className="h-4 w-4" />Create Form</Button></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{stats.map(([l, n]) => <div key={l} className="rounded-lg border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-xl font-semibold">{n}</p></div>)}</div>
    <div className="flex gap-2 overflow-x-auto">{(["all", "active", "draft", "closed"] as Filter[]).map(k => <Button key={k} size="sm" variant={filter === k ? "default" : "secondary"} onClick={() => setFilter(k)} className="capitalize">{k === "all" ? "All Forms" : `${k} Forms`}</Button>)}</div>
    {forms.isPending ? <Skeleton className="h-32 w-full" /> : forms.isError ? <p className="text-sm text-destructive">Forms are unavailable. The forms database setup may not be applied yet.</p> : shown.length === 0 ? <p className="border-y border-border py-6 text-sm text-muted-foreground">No forms here yet.</p> :
      <div className="space-y-3">{shown.map(f => <div key={f.id} className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0"><div className="flex items-center gap-2"><h3 className="truncate font-semibold">{f.title}</h3><span className="shrink-0 rounded bg-muted px-2 py-0.5 text-[10px] uppercase">{f.status}</span></div>
          <p className="text-xs text-muted-foreground">{f.registration_count ?? 0}{f.max_registrations ? ` / ${f.max_registrations}` : ""} registered{f.end_date ? ` · closes ${new Date(f.end_date).toLocaleString()}` : ""}</p></div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" onClick={() => setViewing(f)}><Users className="h-4 w-4" />Registrations</Button>
          <Button size="icon" variant="ghost" aria-label="Edit form" onClick={() => setEditing(f)}><Pencil className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" aria-label="Copy link" disabled={!orgSlug} onClick={() => { void navigator.clipboard.writeText(link(f)); toast.success("Link copied"); }}><Link2 className="h-4 w-4" /></Button>
          {orgSlug && <Button size="icon" variant="ghost" aria-label="Open form" asChild><Link to="/$orgName/forms/$formId" params={{ orgName: orgSlug, formId: f.id }}><ExternalLink className="h-4 w-4" /></Link></Button>}
          <Button size="icon" variant="ghost" aria-label="Duplicate form" onClick={() => void duplicate(f)}><Copy className="h-4 w-4" /></Button>
          <Confirm label={`Delete "${f.title}" and all its registrations?`} onConfirm={async () => { try { await deleteForm(f.id); toast.success("Form deleted"); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } }}><Button size="icon" variant="ghost" aria-label="Delete form"><Trash2 className="h-4 w-4" /></Button></Confirm>
        </div></div>)}</div>}
    <section><h3 className="mb-2 font-semibold">Recent Registrations</h3>{(regs.data ?? []).slice(0, 5).map(r => <p key={r.id} className="truncate border-b border-border py-2 text-sm">{r.profile?.username || r.user_email} <span className="text-muted-foreground">· {all.find(f => f.id === r.form_id)?.title} · {new Date(r.submitted_at).toLocaleString()}</span></p>)}{!regs.data?.length && <p className="text-sm text-muted-foreground">No registrations yet.</p>}</section>
  </div>;
}

function Registrations({ form, rows, onBack, onChanged }: { form: RegistrationForm; rows: Registration[]; onBack: () => void; onChanged: () => void }) {
  const [q, setQ] = useState(""); const [from, setFrom] = useState(""); const [sort, setSort] = useState<"new" | "old">("new"); const [open, setOpen] = useState<string | null>(null);
  const fields = form.fields.filter(f => !["heading", "info"].includes(f.field_type));
  const list = useMemo(() => rows.filter(r => {
    const hay = [r.id, r.user_email, r.profile?.username, r.profile?.full_name, ...Object.values(r.submission_data).map(String)].join(" ").toLowerCase();
    return hay.includes(q.toLowerCase()) && (!from || r.submitted_at >= new Date(from).toISOString());
  }).sort((a, b) => sort === "new" ? b.submitted_at.localeCompare(a.submitted_at) : a.submitted_at.localeCompare(b.submitted_at)), [rows, q, from, sort]);
  const act = async (fn: () => Promise<void>, ok: string) => { try { await fn(); toast.success(ok); onChanged(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } };
  const exportCsv = () => {
    const head = ["Registration ID", "Submitted", "Status", "Email", "Display Name", ...fields.map(f => f.label)];
    const body = list.map(r => [r.id, r.submitted_at, r.status, r.user_email, r.profile?.username ?? "", ...fields.map(f => r.submission_data[f.id])]);
    const blob = new Blob([[head, ...body].map(row => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${form.title.replace(/[^a-z0-9]+/gi, "-")}-registrations.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return <div className="space-y-4 min-w-0">
    <div className="flex flex-wrap items-center gap-2"><Button variant="ghost" size="icon" aria-label="Back to forms" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button><h2 className="mr-auto min-w-0 truncate text-lg font-semibold">{form.title} · {rows.length} registered</h2><Button variant="secondary" onClick={exportCsv} disabled={!list.length}><Download className="h-4 w-4" />Export CSV</Button></div>
    <div className="grid gap-2 sm:grid-cols-3"><Input placeholder="Search registrations" value={q} onChange={e => setQ(e.target.value)} /><Input type="date" aria-label="Registered from" value={from} onChange={e => setFrom(e.target.value)} /><select aria-label="Sort" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={sort} onChange={e => setSort(e.target.value as "new" | "old")}><option value="new">Newest first</option><option value="old">Oldest first</option></select></div>
    {list.length === 0 ? <p className="py-6 text-sm text-muted-foreground">No registrations match.</p> : list.map(r => <div key={r.id} className="rounded-lg border border-border bg-card p-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        {r.profile?.avatar_url ? <img src={r.profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="h-10 w-10 rounded-full bg-muted" />}
        <button type="button" className="min-w-0 text-left" onClick={() => setOpen(open === r.id ? null : r.id)}><p className="truncate font-medium">{r.profile?.username || r.profile?.full_name || r.user_email}</p><p className="truncate text-xs text-muted-foreground">{r.user_email} · {new Date(r.submitted_at).toLocaleString()} · <span className="uppercase">{r.status}</span></p></button>
        <div className="col-span-2 flex flex-wrap gap-1 sm:col-span-1">
          <Button size="sm" variant="secondary" disabled={r.status === "approved"} onClick={() => void act(() => setRegistrationStatus(r.id, "approved"), "Approved")}><Check className="h-4 w-4" />Approve</Button>
          <Button size="sm" variant="secondary" disabled={r.status === "rejected"} onClick={() => void act(() => setRegistrationStatus(r.id, "rejected"), "Rejected")}><X className="h-4 w-4" />Reject</Button>
          <Confirm label="Delete this registration?" onConfirm={() => void act(() => deleteRegistration(r.id), "Deleted")}><Button size="icon" variant="ghost" aria-label="Delete registration"><Trash2 className="h-4 w-4" /></Button></Confirm>
        </div></div>
      {open === r.id && <dl className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
        <div><dt className="text-xs text-muted-foreground">Registration ID</dt><dd className="break-all">{r.id}</dd></div>
        {fields.map(f => { const v = r.submission_data[f.id]; return <div key={f.id}><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="break-words">{v == null || v === "" ? "—" : ["file", "image"].includes(f.field_type) ? <button type="button" className="text-primary underline" onClick={async () => { try { window.open(await attachmentLink(String(v)), "_blank", "noopener"); } catch { toast.error("Attachment unavailable"); } }}>Open attachment</button> : typeof v === "boolean" ? (v ? "Yes" : "No") : Array.isArray(v) ? v.join(", ") : String(v)}</dd></div>; })}
        {r.user_id && <Link to="/members/$id" params={{ id: r.user_id }} className="inline-block text-primary underline">View NepARENA profile</Link>}
      </dl>}
    </div>)}
  </div>;
}
