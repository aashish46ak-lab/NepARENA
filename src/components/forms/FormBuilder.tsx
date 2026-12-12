import { useState, type FormEvent } from "react";
import {
  CheckSquare,
  Image as ImageIcon,
  Loader2,
  Plus,
  QrCode,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { saveForm } from "@/lib/forms";
import {
  formNeedsLogin,
  type FieldType,
  type FormField,
  type RegistrationForm,
} from "@/lib/forms-schema";
import { handleError, sanitizeRpcParam, sanitizeEmail, validateUrl } from "@/lib/security";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

export interface FormBuilderProps {
  organizerId: string;
  initialForm?: RegistrationForm;
  onSaved: () => void;
  onCancel: () => void;
}

type PresetKey = "name" | "ingame" | "phone" | "payment";
type Preset = {
  key: PresetKey;
  toggleLabel: string;
  label: string;
  fieldType: FieldType;
  placeholder: string;
  description: string;
};

const PRESETS: Preset[] = [
  { key: "name", toggleLabel: "Name", label: "Full Name", fieldType: "short_text", placeholder: "Enter your full name", description: "" },
  { key: "ingame", toggleLabel: "Ingame Name", label: "In-Game Name / ID", fieldType: "short_text", placeholder: "e.g. eFootball username / owner ID", description: "" },
  { key: "phone", toggleLabel: "Phone / WhatsApp", label: "WhatsApp / Phone Number", fieldType: "phone", placeholder: "+977 98XXXXXXXX", description: "" },
  { key: "payment", toggleLabel: "Payment SS & QR", label: "Payment Screenshot (eSewa / Bank)", fieldType: "image", placeholder: "", description: "Scan the QR code above, pay the fee, and upload the payment screenshot." },
];

const FIELD_TYPE_LABELS: Partial<Record<FieldType, string>> = {
  short_text: "Short Text",
  long_text: "Long Text",
  number: "Number",
  phone: "Phone",
  email: "Email",
  image: "Screenshot / Image Upload",
  file: "File Upload",
  select: "Dropdown Select",
  radio: "Radio Choice",
  checkboxes: "Checkboxes",
  yes_no: "Yes / No",
};

const CUSTOM_FIELD_TYPES = Object.keys(FIELD_TYPE_LABELS) as FieldType[];
const inputClass = "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-blue-500 focus:outline-none";
const smallInputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-blue-500 focus:outline-none";

function makeField(label = "", fieldType: FieldType = "short_text", placeholder = "", description = "", required = false): FormField {
  return {
    id: crypto.randomUUID(),
    field_type: fieldType,
    label,
    placeholder,
    description,
    required,
    visible: true,
    options: [],
    min_length: null,
    max_length: null,
    min_number: null,
    max_number: null,
    default_value: "",
  };
}

function defaultFields() {
  return PRESETS.map((preset) => makeField(preset.label, preset.fieldType, preset.placeholder, preset.description, true));
}

type FormTemplate = { key: string; label: string; hint: string; fields: () => FormField[] };

const FORM_TEMPLATES: FormTemplate[] = [
  {
    key: "solo",
    label: "Solo Player",
    hint: "Name, in-game ID, WhatsApp, payment screenshot",
    fields: () => PRESETS.map((p) => makeField(p.label, p.fieldType, p.placeholder, p.description, true)),
  },
  {
    key: "team",
    label: "Team Registration",
    hint: "Team name + captain + roster contact + payment",
    fields: () => [
      makeField("Team Name", "short_text", "e.g. Kathmandu Strikers", "", true),
      makeField("Captain Full Name", "short_text", "Enter captain's full name", "", true),
      makeField("Captain In-Game Name / ID", "short_text", "e.g. eFootball username / owner ID", "", true),
      makeField("Captain WhatsApp / Phone", "phone", "+977 98XXXXXXXX", "", true),
      makeField("Payment Screenshot (eSewa / Bank)", "image", "", "Scan the QR code above, pay the fee, and upload the payment screenshot.", true),
    ],
  },
  {
    key: "payment",
    label: "Payment Slip Only",
    hint: "Name + payment screenshot (fastest)",
    fields: () => [
      makeField("Full Name", "short_text", "Enter your full name", "", true),
      makeField("Payment Screenshot (eSewa / Bank)", "image", "", "Scan the QR code above, pay the fee, and upload the payment screenshot.", true),
    ],
  },
  {
    key: "blank",
    label: "Blank",
    hint: "Start from scratch",
    fields: () => [makeField("", "short_text", "", "", false)],
  },
];

export function FormBuilder({ organizerId, initialForm, onSaved, onCancel }: FormBuilderProps) {
  const [title, setTitle] = useState(initialForm?.title ?? "");
  const [description, setDescription] = useState(initialForm?.description ?? "");
  const [eventName, setEventName] = useState(initialForm?.event_name ?? "");
  const [coverImage, setCoverImage] = useState(initialForm?.cover_image ?? "");
  const [paymentQrUrl, setPaymentQrUrl] = useState(initialForm?.payment_qr_url ?? "");
  const [registrationFee, setRegistrationFee] = useState(String(initialForm?.registration_fee ?? 0));
  const [maxRegistrations, setMaxRegistrations] = useState(initialForm?.max_registrations ? String(initialForm.max_registrations) : "");
  const [status, setStatus] = useState<RegistrationForm["status"]>(initialForm?.status ?? "active");
  const [endDate, setEndDate] = useState(initialForm?.end_date ? initialForm.end_date.slice(0, 16) : "");
  const [fields, setFields] = useState<FormField[]>(() => initialForm?.fields.length ? initialForm.fields : defaultFields());
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadImage = async (
    file: File,
    folder: "banners" | "qrs",
    setUrl: (url: string) => void,
    setLoading: (loading: boolean) => void,
  ) => {
    setLoading(true);
    setError(null);
    try {
      const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
      const extension = extensions[file.type];
      if (!extension || file.size > 5 * 1024 * 1024) throw new Error("Use a PNG, JPG or WebP image under 5 MB.");
      const path = `forms/${organizerId}/${folder}/${crypto.randomUUID().toLowerCase()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("uploads").upload(path, file, { upsert: false, contentType: file.type });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("uploads").getPublicUrl(path);
      if (!data.publicUrl) throw new Error("Could not create the public image URL.");
      setUrl(data.publicUrl);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Image upload failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const togglePreset = (preset: Preset, enabled: boolean) => {
    setFields((current) => {
      if (!enabled) return current.filter((field) => field.label !== preset.label);
      if (current.some((field) => field.label === preset.label)) return current;
      return [...current, makeField(preset.label, preset.fieldType, preset.placeholder, preset.description, true)];
    });
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    setFields((current) => current.map((field) => field.id === id ? { ...field, ...patch } : field));
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const fee = Number(registrationFee);
    const slots = maxRegistrations.trim() ? Number(maxRegistrations) : null;
    if (!title.trim()) return setError("Enter a form heading or name.");
    if (!fields.length) return setError("Add at least one registration field.");
    if (fields.some((field) => !field.label.trim())) return setError("Every question needs a label.");
    if (!Number.isFinite(fee) || fee < 0) return setError("Registration fee must be zero or greater.");
    if (slots !== null && (!Number.isInteger(slots) || slots < 1)) return setError("Maximum player slots must be a positive whole number.");
    if (fields.some((field) => ["select", "radio", "checkboxes"].includes(field.field_type) && !field.options.length)) {
      return setError("Add at least one option for every select, radio, or checkbox question.");
    }

    // Sanitize URL fields
    let sanitizedCoverImage = "";
    let sanitizedPaymentQrUrl = "";
    try {
      if (coverImage.trim()) sanitizedCoverImage = validateUrl(coverImage.trim());
      if (paymentQrUrl.trim()) sanitizedPaymentQrUrl = validateUrl(paymentQrUrl.trim());
    } catch {
      return setError("Invalid image URL format. Must be a valid http/https URL.");
    }

    setSaving(true);
    try {
      const payload: RegistrationForm = {
        id: initialForm?.id ?? crypto.randomUUID(),
        organizer_id: organizerId,
        title: sanitizeRpcParam(title.trim()),
        description: sanitizeRpcParam(description.trim()),
        event_name: sanitizeRpcParam(eventName.trim()),
        cover_image: sanitizedCoverImage,
        payment_qr_url: sanitizedPaymentQrUrl,
        registration_fee: fee,
        status,
        start_date: initialForm?.start_date ?? null,
        end_date: endDate ? new Date(endDate).toISOString() : null,
        max_registrations: slots,
        settings: {
          login_required: formNeedsLogin(fields, initialForm?.settings.login_required ?? false),
          multiple_submissions: initialForm?.settings.multiple_submissions ?? false,
          submit_text: initialForm?.settings.submit_text ?? "Submit Registration",
          success_message: initialForm?.settings.success_message ?? "Registration submitted successfully! The organizer will verify your entry soon.",
        },
        fields: fields.map((field) => ({ ...field, label: sanitizeRpcParam(field.label.trim()) })),
      };
      await saveForm(payload);
      onSaved();
    } catch (saveError) {
      setError(handleError(saveError, "FormBuilder.handleSave"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ErrorBoundary
      fallback={
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-6 text-center text-foreground">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-2 text-sm text-muted-foreground">The form builder encountered an error. Please try again or contact support.</p>
          <button type="button" onClick={onCancel} className="mt-4 text-sm text-blue-400 underline">Cancel & go back</button>
        </div>
      }
    >
      <form onSubmit={handleSave} className="space-y-6 rounded-2xl border border-border bg-card p-5 text-foreground md:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <h2 className="text-xl font-bold">{initialForm ? "Edit Registration Form" : "Create Registration Form"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Configure the banner, details, payment QR, and registration questions.</p>
          </div>
          <button type="button" onClick={onCancel} className="flex items-center gap-1 text-sm text-muted-foreground transition hover:text-foreground">
            <X className="h-4 w-4" /> Cancel
          </button>
        </div>

        {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

        {!initialForm ? (
          <div className="rounded-xl border border-border bg-muted/30 p-4">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Start from a template</p>
            <p className="mb-3 text-xs text-muted-foreground">Pick one to pre-fill the questions — you can change everything afterwards.</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {FORM_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setFields(t.fields())}
                  className="rounded-xl border border-border bg-background px-3 py-2.5 text-left transition hover:border-blue-500/50 hover:bg-blue-500/5"
                >
                  <span className="block text-sm font-semibold">{t.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{t.hint}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <ImageIcon className="h-4 w-4 text-blue-400" /> Tournament / Form Banner (Optional)
          </div>
          <label className="flex h-36 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-background transition hover:border-blue-500/50">
            {coverImage ? <img src={coverImage} alt="Form banner preview" className="h-full w-full object-cover" /> : uploadingBanner ? <Loader2 className="h-6 w-6 animate-spin text-blue-400" /> : <><Upload className="mb-2 h-5 w-5 text-blue-400" /><span className="text-xs text-muted-foreground">Upload Banner Image</span></>}
            <input type="file" aria-label="Upload form banner" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={uploadingBanner} onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadImage(file, "banners", setCoverImage, setUploadingBanner);
              event.target.value = "";
            }} />
          </label>
          {coverImage && <button type="button" onClick={() => setCoverImage("")} className="mt-2 text-xs text-red-600 dark:text-red-400 hover:underline">Remove banner</button>}
        </div>

        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <QrCode className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Payment QR Code (Optional — eSewa / Bank QR)
          </div>
          <label className="flex h-36 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-background transition hover:border-emerald-500/50">
            {paymentQrUrl ? <img src={paymentQrUrl} alt="Payment QR preview" className="h-full object-contain p-2" /> : uploadingQr ? <Loader2 className="h-6 w-6 animate-spin text-emerald-600 dark:text-emerald-400" /> : <><QrCode className="mb-2 h-5 w-5 text-emerald-600 dark:text-emerald-400" /><span className="text-xs text-muted-foreground">Upload eSewa / Bank QR</span></>}
            <input type="file" aria-label="Upload payment QR" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={uploadingQr} onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadImage(file, "qrs", setPaymentQrUrl, setUploadingQr);
              event.target.value = "";
            }} />
          </label>
          {paymentQrUrl && <button type="button" onClick={() => setPaymentQrUrl("")} className="mt-2 text-xs text-red-600 dark:text-red-400 hover:underline">Remove QR</button>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="md:col-span-2">
          <label htmlFor="form-title" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Heading / Name *</label>
          <input id="form-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Nepal Championship Cup 2026" className={inputClass} required maxLength={150} />
        </div>
        <div>
          <label htmlFor="form-event" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tournament / Event (Optional)</label>
          <input id="form-event" type="text" value={eventName} onChange={(event) => setEventName(event.target.value)} placeholder="e.g. Winter Cup" className={inputClass} maxLength={150} />
        </div>
        <div>
          <label htmlFor="form-status" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</label>
          <select id="form-status" value={status} onChange={(event) => setStatus(event.target.value as RegistrationForm["status"])} className={inputClass}>
            <option value="active">Active</option><option value="draft">Draft</option><option value="closed">Closed</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div><label htmlFor="form-fee" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Registration Fee (NPR — Optional, 0 for Free)</label><input id="form-fee" type="number" min="0" max="99999999.99" step="0.01" value={registrationFee} onChange={(event) => setRegistrationFee(event.target.value)} placeholder="0" className={inputClass} /></div>
        <div><label htmlFor="form-slots" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Max Player Slots (Optional)</label><input id="form-slots" type="number" min="1" max="100000" step="1" value={maxRegistrations} onChange={(event) => setMaxRegistrations(event.target.value)} placeholder="Unlimited" className={inputClass} /></div>
        <div><label htmlFor="form-closing" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Closing Date (Optional)</label><input id="form-closing" type="datetime-local" value={endDate} onChange={(event) => setEndDate(event.target.value)} className={inputClass} /></div>
      </div>

      <div><label htmlFor="form-details" className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Details / Rules (Optional)</label><textarea id="form-details" rows={4} maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Match rules, prize pool, schedule, or payment notes…" className={inputClass} /></div>

      <fieldset>
        <legend className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Registration Fields</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PRESETS.map((preset) => {
            const enabled = fields.some((field) => field.label === preset.label);
            return <button key={preset.key} type="button" aria-pressed={enabled} onClick={() => togglePreset(preset, !enabled)} className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition ${enabled ? "border-blue-500/60 bg-blue-500/10 text-foreground" : "border-border bg-muted/30 text-muted-foreground"}`}><CheckSquare className={`h-4 w-4 ${enabled ? "text-blue-400" : "text-muted-foreground"}`} />{preset.toggleLabel}</button>;
          })}
        </div>
        {formNeedsLogin(fields) && <p className="mt-3 text-xs text-muted-foreground">Sign-in is required automatically because this form accepts an image or file.</p>}
      </fieldset>

      <div className="space-y-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Form Questions ({fields.length})</span>
          <button type="button" onClick={() => setFields((current) => [...current, makeField()])} className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted/70"><Plus className="h-3.5 w-3.5" /> Add Custom Question</button>
        </div>
        <div className="space-y-3">
          {fields.map((field, index) => {
            const isPaymentScreenshot = field.label === "Payment Screenshot (eSewa / Bank)" && field.field_type === "image";
            return <div key={field.id} className="grid grid-cols-1 items-center gap-3 rounded-xl border border-border bg-muted/30 p-3.5 md:grid-cols-12">
              <div className="md:col-span-4"><input aria-label={`Question ${index + 1} label`} type="text" maxLength={150} value={field.label} onChange={(event) => updateField(field.id, { label: event.target.value })} placeholder={`Question ${index + 1} label`} className={smallInputClass} /></div>
              <div className="md:col-span-3"><select aria-label={`Question ${index + 1} type`} value={field.field_type} onChange={(event) => updateField(field.id, { field_type: event.target.value as FieldType })} className={smallInputClass}>{CUSTOM_FIELD_TYPES.map((type) => <option key={type} value={type}>{FIELD_TYPE_LABELS[type]}</option>)}</select></div>
              <div className="md:col-span-3"><input aria-label={`Question ${index + 1} placeholder`} type="text" maxLength={200} value={field.placeholder} onChange={(event) => updateField(field.id, { placeholder: event.target.value })} placeholder="Placeholder (optional)" className={smallInputClass} /></div>
              <div className="flex items-center justify-between gap-3 md:col-span-2">
                {!isPaymentScreenshot && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /> Required
                  </label>
                )}
                {isPaymentScreenshot && (
                  <span className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckSquare className="h-3.5 w-3.5" /> Required (conditional)
                  </span>
                )}
                <button type="button" onClick={() => setFields((current) => current.filter((item) => item.id !== field.id))} className="p-1 text-muted-foreground transition hover:text-red-600 dark:text-red-400" aria-label={`Delete question ${index + 1}`}><Trash2 className="h-4 w-4" /></button>
              </div>
              {["select", "radio", "checkboxes"].includes(field.field_type) && <div className="md:col-span-12"><input aria-label={`Question ${index + 1} options`} type="text" value={field.options.join(", ")} onChange={(event) => updateField(field.id, { options: event.target.value.split(",").map((option) => option.trim()).filter(Boolean) })} placeholder="Options separated by commas (e.g. Solo, Duo, Squad)" className={smallInputClass} /></div>}
            </div>;
          })}
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <button type="button" onClick={onCancel} className="rounded-xl border border-border px-5 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted">Cancel</button>
        <button type="submit" disabled={saving || uploadingBanner || uploadingQr} className="inline-flex items-center gap-2 rounded-xl btn-primary-high-contrast px-6 py-2.5 text-sm font-semibold">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{status === "draft" ? "Save Draft" : "Save Form"}</button>
      </div>
    </form>
    </ErrorBoundary>
  );
}
