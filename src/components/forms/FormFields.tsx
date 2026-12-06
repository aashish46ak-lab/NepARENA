import type { FormField, Answers } from "@/lib/forms-schema";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { uploadFormFile } from "@/lib/forms";
import { toast } from "sonner";
import { useState } from "react";
export function FormFields({ fields, answers, onChange, formId, preview = false }: { fields: FormField[]; answers: Answers; onChange: (a: Answers) => void; formId: string; preview?: boolean }) {
  const [uploading, setUploading] = useState<string | null>(null);
  const set = (id: string, value: Answers[string]) => onChange({ ...answers, [id]: value });
  return <div className="space-y-5">{fields.filter(f => f.visible).map(f => {
    if (f.field_type === "heading") return <h3 key={f.id} className="border-b border-border pb-2 text-lg font-semibold break-words">{f.label}</h3>;
    if (f.field_type === "info") return <p key={f.id} className="whitespace-pre-wrap text-sm text-muted-foreground break-words">{f.label}{f.description && <span className="block mt-1">{f.description}</span>}</p>;
    const value = answers[f.id] ?? f.default_value;
    const props = { id: f.id, required: f.required, placeholder: f.placeholder, minLength: f.min_length ?? undefined, maxLength: f.max_length ?? 10000, disabled: preview };
    return <div key={f.id} className="min-w-0 space-y-2"><Label htmlFor={f.id}>{f.label}{f.required && <span className="text-destructive"> *</span>}</Label>
      {f.description && <p className="text-xs text-muted-foreground break-words">{f.description}</p>}
      {f.field_type === "long_text" ? <Textarea {...props} value={String(value)} onChange={e => set(f.id, e.target.value)} />
        : ["select", "radio", "yes_no"].includes(f.field_type) ? <select id={f.id} required={f.required} disabled={preview} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={typeof value === "boolean" ? String(value) : String(value)} onChange={e => set(f.id, f.field_type === "yes_no" ? e.target.value === "true" : e.target.value)}><option value="">Choose…</option>{(f.field_type === "yes_no" ? ["true", "false"] : f.options).map(o => <option key={o} value={o}>{o === "true" && f.field_type === "yes_no" ? "Yes" : o === "false" && f.field_type === "yes_no" ? "No" : o}</option>)}</select>
        : f.field_type === "checkboxes" ? <div className="space-y-2">{f.options.map(o => <label key={o} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={preview} checked={Array.isArray(value) && value.includes(o)} onChange={e => { const list = Array.isArray(value) ? value : []; set(f.id, e.target.checked ? [...list, o] : list.filter(x => x !== o)); }} />{o}</label>)}</div>
        : ["file", "image"].includes(f.field_type) ? <><Input type="file" id={f.id} disabled={preview || uploading !== null} accept={f.field_type === "image" ? "image/png,image/jpeg,image/webp" : "application/pdf,image/png,image/jpeg,image/webp"} onChange={async e => { const file = e.target.files?.[0]; if (!file) return; setUploading(f.id); try { set(f.id, await uploadFormFile(file, formId, f.field_type === "image")); } catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); } finally { setUploading(null); } }} /><p className="text-xs text-muted-foreground">{uploading === f.id ? "Uploading…" : value ? "Attachment ready" : "Up to 5 MB · Sign in for attachments"}</p></>
        : <Input {...props} type={f.field_type === "number" ? "number" : f.field_type === "email" ? "email" : f.field_type === "phone" ? "tel" : f.field_type === "url" ? "url" : f.field_type === "date" ? "date" : "text"} step={f.field_type === "number" ? "any" : undefined} min={f.min_number ?? undefined} max={f.max_number ?? undefined} value={String(value)} onChange={e => set(f.id, e.target.value)} />}
    </div>;
  })}</div>;
}
