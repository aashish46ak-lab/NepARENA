import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileImage,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  attachmentLink,
  deleteForm,
  deleteRegistration,
  listOrganizerForms,
  listRegistrations,
  saveForm,
  setRegistrationStatus,
  type Registration,
} from "@/lib/forms";
import type { RegistrationForm } from "@/lib/forms-schema";
import { FormBuilder } from "./FormBuilder";

type Filter = "all" | "active" | "draft" | "closed";

function Confirm({ label, onConfirm, children }: { label: string; onConfirm: () => void; children: ReactNode }) {
  return <AlertDialog><AlertDialogTrigger asChild>{children}</AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{label}</AlertDialogTitle><AlertDialogDescription>This cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}

function csvCell(value: unknown) {
  const text = Array.isArray(value) ? value.join("; ") : value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function FormsPanel({ organizerId, orgSlug }: { organizerId: string | null; orgSlug: string | null }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RegistrationForm | null>(null);
  const [viewing, setViewing] = useState<RegistrationForm | null>(null);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const forms = useQuery({ queryKey: ["org_forms", organizerId], enabled: !!organizerId, queryFn: () => listOrganizerForms(organizerId!) });
  const formIds = (forms.data ?? []).map((form) => form.id);
  const registrations = useQuery({ queryKey: ["org_form_regs", organizerId, formIds.join(",")], enabled: formIds.length > 0, queryFn: () => listRegistrations(formIds) });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["org_forms", organizerId] });
    void queryClient.invalidateQueries({ queryKey: ["org_form_regs"] });
    void queryClient.invalidateQueries({ queryKey: ["active_forms"] });
  };
  const closeBuilder = () => { setCreating(false); setEditing(null); };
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
      await saveForm({ ...form, id: crypto.randomUUID(), title: `${form.title} (copy)`.slice(0, 150), status: "draft", fields: form.fields.map((field) => ({ ...field, id: crypto.randomUUID() })) });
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
  if (creating || editing) return <FormBuilder organizerId={organizerId} initialForm={editing ?? undefined} onCancel={closeBuilder} onSaved={() => {
    toast.success(editing ? "Form updated" : "Form created and added to the list");
    closeBuilder();
    refresh();
  }} />;
  if (viewing) return <Registrations form={viewing} rows={(registrations.data ?? []).filter((row) => row.form_id === viewing.id)} loading={registrations.isPending} loadError={registrations.isError} onBack={() => setViewing(null)} onChanged={refresh} />;

  const all = forms.data ?? [];
  const shown = filter === "all" ? all : all.filter((form) => form.status === filter);
  const stats = [["All Forms", all.length], ["Active", all.filter((form) => form.status === "active").length], ["Drafts", all.filter((form) => form.status === "draft").length], ["Closed", all.filter((form) => form.status === "closed").length], ["Submissions", registrations.data?.length ?? 0]] as const;

  return <div className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-center gap-3"><div className="mr-auto"><h2 className="text-lg font-semibold">Registration Forms</h2><p className="text-xs text-muted-foreground">Create forms, share links, and review player entries.</p></div><Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Create Form</Button></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{stats.map(([label, count]) => <div key={label} className="rounded-lg border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-semibold">{count}</p></div>)}</div>
    <div className="flex gap-2 overflow-x-auto pb-1">{(["all", "active", "draft", "closed"] as Filter[]).map((key) => <Button key={key} size="sm" variant={filter === key ? "default" : "secondary"} onClick={() => setFilter(key)} className="shrink-0 capitalize">{key === "all" ? "All Forms" : `${key} Forms`}</Button>)}</div>

    {forms.isPending ? <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div> : forms.isError ? <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4"><p className="text-sm font-medium text-destructive">Could not load your forms.</p><p className="mt-1 break-words text-xs text-muted-foreground">{forms.error instanceof Error ? forms.error.message : "Confirm that the Forms SQL setup has been applied, then retry."}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void forms.refetch()}>Retry</Button></div> : shown.length === 0 ? <p className="border-y border-border py-8 text-center text-sm text-muted-foreground">No forms here yet. Create your first registration form.</p> : <div className="space-y-3">{shown.map((form) => <article key={form.id} className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-lg border border-border bg-card p-4 xl:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><h3 className="break-words font-semibold">{form.title}</h3><span className="shrink-0 rounded bg-muted px-2 py-0.5 text-[10px] uppercase">{form.status}</span></div>
        <p className="mt-1 text-xs text-muted-foreground">{form.registration_count ?? 0}{form.max_registrations ? ` / ${form.max_registrations}` : ""} registered · {form.registration_fee > 0 ? `NPR ${form.registration_fee}` : "Free"}{form.end_date ? ` · closes ${new Date(form.end_date).toLocaleString()}` : ""}</p>
        {orgSlug && <button type="button" onClick={() => void copyLink(form)} className="mt-2 flex max-w-full items-center gap-1.5 text-left text-xs text-primary hover:underline"><Link2 className="h-3 w-3 shrink-0" /><span className="truncate">/{orgSlug}/forms/{form.id}</span></button>}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <select aria-label={`Status for ${form.title}`} value={form.status} disabled={statusBusy === form.id} onChange={(event) => void changeStatus(form, event.target.value as RegistrationForm["status"])} className="h-9 rounded-md border border-input bg-background px-2 text-xs"><option value="active">Active</option><option value="draft">Draft</option><option value="closed">Closed</option></select>
        {statusBusy === form.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <Button size="sm" variant="secondary" onClick={() => setViewing(form)}><Users className="h-4 w-4" /> Submissions</Button>
        <Button size="icon" variant="ghost" aria-label="Edit form" onClick={() => setEditing(form)}><Pencil className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" aria-label="Copy public form link" disabled={!orgSlug} onClick={() => void copyLink(form)}><Copy className="h-4 w-4" /></Button>
        {orgSlug && <Button size="icon" variant="ghost" aria-label="Open public form" asChild><Link to="/$orgName/forms/$formId" params={{ orgName: orgSlug, formId: form.id }}><ExternalLink className="h-4 w-4" /></Link></Button>}
        <Button size="icon" variant="ghost" aria-label="Duplicate form" onClick={() => void duplicate(form)}><Copy className="h-4 w-4" /></Button>
        <Confirm label={`Delete "${form.title}" and all its submissions?`} onConfirm={() => { void (async () => { try { await deleteForm(form.id); toast.success("Form deleted"); refresh(); } catch (deleteError) { toast.error(deleteError instanceof Error ? deleteError.message : "Delete failed"); } })(); }}><Button size="icon" variant="ghost" aria-label="Delete form"><Trash2 className="h-4 w-4" /></Button></Confirm>
      </div>
    </article>)}</div>}

    <section><h3 className="mb-2 font-semibold">Recent Submissions</h3>{registrations.isPending ? <Skeleton className="h-20 w-full" /> : (registrations.data ?? []).slice(0, 5).map((row) => <p key={row.id} className="truncate border-b border-border py-2 text-sm">{row.profile?.username || row.user_email} <span className="text-muted-foreground">· {all.find((form) => form.id === row.form_id)?.title} · {new Date(row.submitted_at).toLocaleString()} · {row.status}</span></p>)}{!registrations.isPending && !registrations.data?.length && <p className="text-sm text-muted-foreground">No submissions yet.</p>}</section>
  </div>;
}

function AttachmentPreview({ path, image }: { path: string; image: boolean }) {
  const query = useQuery({ queryKey: ["form_attachment", path], queryFn: () => attachmentLink(path), staleTime: 8 * 60 * 1000 });
  if (query.isPending) return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading private attachment…</p>;
  if (query.isError || !query.data) return <p className="text-xs text-destructive">Attachment unavailable.</p>;
  return <div className="space-y-2">{image && <a href={query.data} target="_blank" rel="noopener noreferrer"><img src={query.data} alt="Submitted payment screenshot" className="max-h-72 max-w-full rounded-lg border border-border object-contain" loading="lazy" /></a>}<Button asChild size="sm" variant="outline"><a href={query.data} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open {image ? "payment screenshot" : "attachment"}</a></Button></div>;
}

function Registrations({ form, rows, loading, loadError, onBack, onChanged }: { form: RegistrationForm; rows: Registration[]; loading: boolean; loadError: boolean; onBack: () => void; onChanged: () => void }) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [sort, setSort] = useState<"new" | "old">("new");
  const [open, setOpen] = useState<string | null>(null);
  const fields = form.fields.filter((field) => !["heading", "info"].includes(field.field_type));
  const list = useMemo(() => rows.filter((row) => {
    const haystack = [row.id, row.user_email, row.profile?.username, row.profile?.full_name, ...Object.values(row.submission_data).map(String)].join(" ").toLowerCase();
    return haystack.includes(search.toLowerCase()) && (!from || row.submitted_at >= new Date(from).toISOString());
  }).sort((a, b) => sort === "new" ? b.submitted_at.localeCompare(a.submitted_at) : a.submitted_at.localeCompare(b.submitted_at)), [rows, search, from, sort]);

  const act = async (action: () => Promise<void>, success: string) => {
    try { await action(); toast.success(success); onChanged(); } catch (actionError) { toast.error(actionError instanceof Error ? actionError.message : "Action failed"); }
  };
  const exportCsv = () => {
    const heading = ["Submission ID", "Submitted", "Status", "Email", "Display Name", ...fields.map((field) => field.label)];
    const body = list.map((row) => [row.id, row.submitted_at, row.status, row.user_email, row.profile?.username ?? "", ...fields.map((field) => row.submission_data[field.id])]);
    const blob = new Blob([[heading, ...body].map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `${form.title.replace(/[^a-z0-9]+/gi, "-")}-submissions.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  };

  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center gap-2"><Button variant="ghost" size="icon" aria-label="Back to forms" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button><div className="mr-auto min-w-0"><h2 className="truncate text-lg font-semibold">{form.title}</h2><p className="text-xs text-muted-foreground">{rows.length} submissions</p></div><Button variant="secondary" onClick={exportCsv} disabled={!list.length}><Download className="h-4 w-4" /> Export CSV</Button></div>
    <div className="grid gap-2 sm:grid-cols-3"><Input placeholder="Search submissions" value={search} onChange={(event) => setSearch(event.target.value)} /><Input type="date" aria-label="Submitted from" value={from} onChange={(event) => setFrom(event.target.value)} /><select aria-label="Sort submissions" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={sort} onChange={(event) => setSort(event.target.value as "new" | "old")}><option value="new">Newest first</option><option value="old">Oldest first</option></select></div>
    {loading ? <Skeleton className="h-32 w-full" /> : loadError ? <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm"><p className="font-medium text-destructive">Could not load submissions.</p><Button variant="outline" size="sm" className="mt-3" onClick={onChanged}>Retry</Button></div> : list.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No submissions match.</p> : list.map((row) => <article key={row.id} className="rounded-lg border border-border bg-card p-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        {row.profile?.avatar_url ? <img src={row.profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="grid h-10 w-10 place-items-center rounded-full bg-muted"><FileImage className="h-4 w-4 text-muted-foreground" /></div>}
        <button type="button" className="min-w-0 text-left" onClick={() => setOpen(open === row.id ? null : row.id)} aria-expanded={open === row.id}><p className="truncate font-medium">{row.profile?.username || row.profile?.full_name || row.user_email}</p><p className="truncate text-xs text-muted-foreground">{row.user_email} · {new Date(row.submitted_at).toLocaleString()} · <span className="uppercase">{row.status}</span></p></button>
        <div className="col-span-2 flex flex-wrap gap-1 lg:col-span-1"><Button size="sm" variant="secondary" disabled={row.status === "approved"} onClick={() => void act(() => setRegistrationStatus(row.id, "approved"), "Submission approved")}><Check className="h-4 w-4" /> Approve</Button><Button size="sm" variant="secondary" disabled={row.status === "rejected"} onClick={() => void act(() => setRegistrationStatus(row.id, "rejected"), "Submission rejected")}><X className="h-4 w-4" /> Reject</Button><Confirm label="Delete this submission?" onConfirm={() => void act(() => deleteRegistration(row.id), "Submission deleted")}><Button size="icon" variant="ghost" aria-label="Delete submission"><Trash2 className="h-4 w-4" /></Button></Confirm></div>
      </div>
      {open === row.id && <dl className="mt-3 space-y-3 border-t border-border pt-3 text-sm"><div><dt className="text-xs text-muted-foreground">Submission ID</dt><dd className="break-all">{row.id}</dd></div>{fields.map((field) => { const value = row.submission_data[field.id]; return <div key={field.id}><dt className="mb-1 text-xs text-muted-foreground">{field.label}</dt><dd className="break-words">{value == null || value === "" ? "—" : ["file", "image"].includes(field.field_type) ? <AttachmentPreview path={String(value)} image={field.field_type === "image"} /> : typeof value === "boolean" ? value ? "Yes" : "No" : Array.isArray(value) ? value.join(", ") : String(value)}</dd></div>; })}{row.user_id && <Link to="/members/$id" params={{ id: row.user_id }} className="inline-block text-primary underline">View NepARENA profile</Link>}</dl>}
    </article>)}
  </div>;
}
