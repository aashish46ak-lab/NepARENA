import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { uploadFormFile } from "@/lib/forms";
import type { Answers, FormField } from "@/lib/forms-schema";

export function FormFields({
  fields,
  answers,
  onChange,
  formId,
  preview = false,
}: {
  fields: FormField[];
  answers: Answers;
  onChange: (answers: Answers) => void;
  formId: string;
  preview?: boolean;
}) {
  const [uploading, setUploading] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);
  const objectUrls = useRef<Record<string, string>>({});
  const set = (id: string, value: Answers[string]) => onChange({ ...answers, [id]: value });

  useEffect(() => {
    return () => {
      Object.values(objectUrls.current).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const onFile = async (field: FormField, file: File | undefined) => {
    if (!file) return;
    setUploading(field.id);
    try {
      if (objectUrls.current[field.id]) URL.revokeObjectURL(objectUrls.current[field.id]);
      if (file.type.startsWith("image/")) {
        const local = URL.createObjectURL(file);
        objectUrls.current[field.id] = local;
        setPreviews((p) => ({ ...p, [field.id]: local }));
      } else {
        setPreviews((p) => {
          const next = { ...p };
          delete next[field.id];
          return next;
        });
      }
      const path = await uploadFormFile(file, formId, field.field_type === "image");
      set(field.id, path);
      toast.success("Uploaded");
    } catch (uploadError) {
      toast.error(uploadError instanceof Error ? uploadError.message : "Upload failed");
    } finally {
      setUploading(null);
    }
  };

  return (
    <div className="space-y-5">
      {fields
        .filter((field) => field.visible)
        .map((field) => {
          if (field.field_type === "heading") {
            return (
              <h3 key={field.id} className="break-words border-b border-border pb-2 text-lg font-semibold">
                {field.label}
              </h3>
            );
          }
          if (field.field_type === "info") {
            return (
              <p key={field.id} className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                {field.label}
                {field.description && <span className="mt-1 block">{field.description}</span>}
              </p>
            );
          }

          const value = answers[field.id] ?? field.default_value;
          const isRiotField = /riot/i.test(field.label);
          const common = {
            id: field.id,
            required: field.required,
            placeholder: field.placeholder || (isRiotField ? "emperor#SHIN" : undefined),
            minLength: field.min_length ?? undefined,
            maxLength: field.max_length ?? 10000,
            disabled: preview,
          };

          const isUpload = field.field_type === "file" || field.field_type === "image";
          const isPaymentSs =
            isUpload &&
            /payment|screenshot|ss|slip|esewa|khalti|receipt/i.test(`${field.label} ${field.description || ""}`);

          return (
            <div key={field.id} className="min-w-0 space-y-2">
              <Label htmlFor={field.id} className="inline-flex flex-wrap items-center gap-2">
                <span>{field.label}</span>
                {field.required ? (
                  <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">
                    req
                  </span>
                ) : null}
              </Label>
              {field.description && (
                <p className="break-words text-xs text-muted-foreground">{field.description}</p>
              )}
              {isRiotField ? (
                <p className="text-[11px] text-sky-600 dark:text-sky-400">
                  Format: <span className="font-mono font-semibold">username#TAG</span> — e.g. emperor#SHIN
                </p>
              ) : null}
              {field.field_type === "long_text" ? (
                <Textarea {...common} value={String(value)} onChange={(event) => set(field.id, event.target.value)} />
              ) : field.field_type === "select" ? (
                <select
                  id={field.id}
                  required={field.required}
                  disabled={preview}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={String(value)}
                  onChange={(event) => set(field.id, event.target.value)}
                >
                  <option value="">Choose…</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : field.field_type === "radio" ? (
                <div role="radiogroup" aria-label={field.label} className="space-y-2">
                  {field.options.map((option) => (
                    <label key={option} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name={field.id}
                        value={option}
                        disabled={preview}
                        required={field.required}
                        checked={value === option}
                        onChange={() => set(field.id, option)}
                      />
                      {option}
                    </label>
                  ))}
                </div>
              ) : field.field_type === "yes_no" ? (
                <div role="radiogroup" aria-label={field.label} className="flex gap-5">
                  {(
                    [
                      ["true", "Yes"],
                      ["false", "No"],
                    ] as const
                  ).map(([option, label]) => (
                    <label key={option} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name={field.id}
                        disabled={preview}
                        required={field.required}
                        checked={value === (option === "true")}
                        onChange={() => set(field.id, option === "true")}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              ) : field.field_type === "checkboxes" ? (
                <div className="space-y-2">
                  {field.options.map((option) => (
                    <label key={option} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        disabled={preview}
                        checked={Array.isArray(value) && value.includes(option)}
                        onChange={(event) => {
                          const list = Array.isArray(value) ? value : [];
                          set(
                            field.id,
                            event.target.checked ? [...list, option] : list.filter((item) => item !== option),
                          );
                        }}
                      />
                      {option}
                    </label>
                  ))}
                </div>
              ) : isUpload ? (
                <div className="space-y-3">
                  <input
                    type="file"
                    id={field.id}
                    className="sr-only"
                    disabled={preview || uploading !== null}
                    accept={
                      field.field_type === "image"
                        ? "image/png,image/jpeg,image/webp"
                        : "application/pdf,image/png,image/jpeg,image/webp"
                    }
                    onChange={(event) => {
                      void onFile(field, event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  <label
                    htmlFor={field.id}
                    className={`flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                      preview || uploading
                        ? "cursor-not-allowed border-border bg-muted opacity-60"
                        : "border-emerald-500/40 bg-emerald-500/10 hover:border-emerald-400/60 hover:bg-emerald-500/15"
                    }`}
                  >
                    {uploading === field.id ? (
                      <>
                        <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
                        <span className="text-sm font-bold text-emerald-200">Uploading…</span>
                      </>
                    ) : (
                      <>
                        {isPaymentSs || field.field_type === "image" ? (
                          <ImagePlus className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Upload className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <span className="text-base font-bold text-foreground">
                          {isPaymentSs ? "Upload SS" : field.field_type === "image" ? "Upload Image" : "Choose File"}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {field.field_type === "image" ? "PNG, JPG or WebP · max 5 MB" : "PDF or image · max 5 MB"}
                        </span>
                      </>
                    )}
                  </label>
                  {(previews[field.id] || (typeof value === "string" && value && field.field_type === "image")) && (
                    <div className="overflow-hidden rounded-xl border border-border bg-muted">
                      {previews[field.id] ? (
                        <button type="button" className="block w-full" onClick={() => setLightbox(previews[field.id])}>
                          <img src={previews[field.id]} alt="Upload preview" className="max-h-56 w-full object-contain" />
                          <span className="block border-t border-border py-1.5 text-center text-[11px] text-muted-foreground">
                            Tap to view full size
                          </span>
                        </button>
                      ) : (
                        <p className="p-3 text-center text-xs text-emerald-600 dark:text-emerald-300">Attachment ready ✓</p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <Input
                  {...common}
                  type={
                    field.field_type === "number"
                      ? "number"
                      : field.field_type === "email"
                        ? "email"
                        : field.field_type === "phone"
                          ? "tel"
                          : field.field_type === "url"
                            ? "url"
                            : field.field_type === "date"
                              ? "date"
                              : "text"
                  }
                  step={field.field_type === "number" ? "any" : undefined}
                  min={field.min_number ?? undefined}
                  max={field.max_number ?? undefined}
                  value={String(value)}
                  onChange={(event) => set(field.id, event.target.value)}
                />
              )}
            </div>
          );
        })}
      {lightbox ? (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/95 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full border border-border bg-muted px-3 py-1.5 text-sm text-foreground"
            onClick={() => setLightbox(null)}
          >
            Close
          </button>
          <img
            src={lightbox}
            alt="Full size upload"
            className="max-h-[90vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  );
}
