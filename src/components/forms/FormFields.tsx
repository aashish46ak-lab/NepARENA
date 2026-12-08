import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { uploadFormFile } from "@/lib/forms";
import type { Answers, FormField } from "@/lib/forms-schema";

export function FormFields({ fields, answers, onChange, formId, preview = false }: { fields: FormField[]; answers: Answers; onChange: (answers: Answers) => void; formId: string; preview?: boolean }) {
  const [uploading, setUploading] = useState<string | null>(null);
  const set = (id: string, value: Answers[string]) => onChange({ ...answers, [id]: value });

  return <div className="space-y-5">{fields.filter((field) => field.visible).map((field) => {
    if (field.field_type === "heading") return <h3 key={field.id} className="break-words border-b border-border pb-2 text-lg font-semibold">{field.label}</h3>;
    if (field.field_type === "info") return <p key={field.id} className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{field.label}{field.description && <span className="mt-1 block">{field.description}</span>}</p>;

    const value = answers[field.id] ?? field.default_value;
    const common = { id: field.id, required: field.required, placeholder: field.placeholder, minLength: field.min_length ?? undefined, maxLength: field.max_length ?? 10000, disabled: preview };

    return <div key={field.id} className="min-w-0 space-y-2">
      <Label htmlFor={field.id}>{field.label}{field.required && <span className="text-destructive"> *</span>}</Label>
      {field.description && <p className="break-words text-xs text-muted-foreground">{field.description}</p>}
      {field.field_type === "long_text" ? <Textarea {...common} value={String(value)} onChange={(event) => set(field.id, event.target.value)} />
        : field.field_type === "select" ? <select id={field.id} required={field.required} disabled={preview} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={String(value)} onChange={(event) => set(field.id, event.target.value)}><option value="">Choose…</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>
        : field.field_type === "radio" ? <div role="radiogroup" aria-label={field.label} className="space-y-2">{field.options.map((option) => <label key={option} className="flex items-center gap-2 text-sm"><input type="radio" name={field.id} value={option} disabled={preview} required={field.required} checked={value === option} onChange={() => set(field.id, option)} />{option}</label>)}</div>
        : field.field_type === "yes_no" ? <div role="radiogroup" aria-label={field.label} className="flex gap-5">{[["true", "Yes"], ["false", "No"]].map(([option, label]) => <label key={option} className="flex items-center gap-2 text-sm"><input type="radio" name={field.id} disabled={preview} required={field.required} checked={value === (option === "true")} onChange={() => set(field.id, option === "true")} />{label}</label>)}</div>
        : field.field_type === "checkboxes" ? <div className="space-y-2">{field.options.map((option) => <label key={option} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={preview} checked={Array.isArray(value) && value.includes(option)} onChange={(event) => { const list = Array.isArray(value) ? value : []; set(field.id, event.target.checked ? [...list, option] : list.filter((item) => item !== option)); }} />{option}</label>)}</div>
        : ["file", "image"].includes(field.field_type) ? <div className="space-y-2"><Input type="file" id={field.id} disabled={preview || uploading !== null} accept={field.field_type === "image" ? "image/png,image/jpeg,image/webp" : "application/pdf,image/png,image/jpeg,image/webp"} onChange={async (event) => { const file = event.target.files?.[0]; if (!file) return; setUploading(field.id); try { set(field.id, await uploadFormFile(file, formId, field.field_type === "image")); } catch (uploadError) { toast.error(uploadError instanceof Error ? uploadError.message : "Upload failed"); } finally { setUploading(null); event.target.value = ""; } }} /><p className="flex items-center gap-1.5 text-xs text-muted-foreground">{uploading === field.id ? <><Loader2 className="h-3 w-3 animate-spin" /> Uploading…</> : value ? "Attachment ready" : "Up to 5 MB · Sign in for attachments"}</p></div>
        : <Input {...common} type={field.field_type === "number" ? "number" : field.field_type === "email" ? "email" : field.field_type === "phone" ? "tel" : field.field_type === "url" ? "url" : field.field_type === "date" ? "date" : "text"} step={field.field_type === "number" ? "any" : undefined} min={field.min_number ?? undefined} max={field.max_number ?? undefined} value={String(value)} onChange={(event) => set(field.id, event.target.value)} />}
    </div>;
  })}</div>;
}
