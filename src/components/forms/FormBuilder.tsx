import React, { useState } from 'react';
import {
  Upload,
  QrCode,
  Plus,
  Trash2,
  CheckSquare,
  Save,
  X,
  Loader2,
  Image as ImageIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';

export type FieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'email'
  | 'phone'
  | 'select'
  | 'radio'
  | 'checkboxes'
  | 'date'
  | 'image'
  | 'url'
  | 'yes_no';

export interface BuilderField {
  id: string;
  field_type: FieldType;
  label: string;
  placeholder: string;
  description: string;
  required: boolean;
  visible: boolean;
  options: string[];
}

export interface FormBuilderProps {
  organizerId: string;
  initialForm?: any;
  onSaved: () => void;
  onCancel: () => void;
}

const makeUuid = () => crypto.randomUUID();

export function FormBuilder({
  organizerId,
  initialForm,
  onSaved,
  onCancel,
}: FormBuilderProps) {
  const [title, setTitle] = useState(initialForm?.title || '');
  const [eventName, setEventName] = useState(initialForm?.event_name || '');
  const [description, setDescription] = useState(initialForm?.description || '');
  const [coverImage, setCoverImage] = useState(initialForm?.cover_image || '');
  const [paymentQrUrl, setPaymentQrUrl] = useState(initialForm?.payment_qr_url || '');
  const [registrationFee, setRegistrationFee] = useState<string>(
    initialForm?.registration_fee ? String(initialForm.registration_fee) : '0'
  );
  const [maxRegistrations, setMaxRegistrations] = useState<string>(
    initialForm?.max_registrations ? String(initialForm.max_registrations) : ''
  );
  const [status, setStatus] = useState<'draft' | 'active' | 'closed'>(
    initialForm?.status || 'active'
  );
  const [endDate, setEndDate] = useState(
    initialForm?.end_date ? initialForm.end_date.slice(0, 16) : ''
  );

  // Quick presets matching your screenshot
  const [presetName, setPresetName] = useState(true);
  const [presetIgn, setPresetIgn] = useState(true);
  const [presetPhone, setPresetPhone] = useState(true);
  const [presetPaymentSs, setPresetPaymentSs] = useState(true);

  const [fields, setFields] = useState<BuilderField[]>(() => {
    if (initialForm?.fields?.length) return initialForm.fields;
    return [
      {
        id: makeUuid(),
        field_type: 'short_text',
        label: 'Full Name',
        placeholder: 'Enter your full name',
        description: '',
        required: true,
        visible: true,
        options: [],
      },
      {
        id: makeUuid(),
        field_type: 'short_text',
        label: 'In-Game Name / ID',
        placeholder: 'e.g. eFootball Username / Owner ID',
        description: '',
        required: true,
        visible: true,
        options: [],
      },
      {
        id: makeUuid(),
        field_type: 'phone',
        label: 'WhatsApp / Phone Number',
        placeholder: '+977 98XXXXXXXX',
        description: '',
        required: true,
        visible: true,
        options: [],
      },
      {
        id: makeUuid(),
        field_type: 'image',
        label: 'Payment Screenshot (eSewa / Bank)',
        placeholder: '',
        description: 'Scan the QR code above, pay the fee, and upload payment screenshot.',
        required: true,
        visible: true,
        options: [],
      },
    ];
  });

  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Upload helper (uses existing public bucket e.g. 'images' or 'avatars' or 'uploads')
  const handleImageUpload = async (
    file: File,
    folder: 'banners' | 'qrs',
    setUrl: (url: string) => void,
    setLoading: (b: boolean) => void
  ) => {
    try {
      setLoading(true);
      setError(null);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const path = `forms/${organizerId}/${folder}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${ext}`;

      // Project ko existing public storage bucket ('uploads' wa 'public' wa 'images')
      const bucketName = 'uploads';
      const { error: upErr } = await supabase.storage
        .from(bucketName)
        .upload(path, file, { upsert: true });

      if (upErr) throw upErr;

      const { data } = supabase.storage.from(bucketName).getPublicUrl(path);
      setUrl(data.publicUrl);
    } catch (err: any) {
      setError(err.message || 'Image upload failed. Storage bucket check garnuhos.');
    } finally {
      setLoading(false);
    }
  };

  const togglePreset = (
    enabled: boolean,
    setEnabled: (v: boolean) => void,
    label: string,
    fieldType: FieldType,
    placeholder: string,
    description = ''
  ) => {
    setEnabled(enabled);
    if (enabled) {
      if (!fields.some((f) => f.label === label)) {
        setFields((prev) => [
          ...prev,
          {
            id: makeUuid(),
            field_type: fieldType,
            label,
            placeholder,
            description,
            required: true,
            visible: true,
            options: [],
          },
        ]);
      }
    } else {
      setFields((prev) => prev.filter((f) => f.label !== label));
    }
  };

  const addCustomField = () => {
    setFields((prev) => [
      ...prev,
      {
        id: makeUuid(),
        field_type: 'short_text',
        label: '',
        placeholder: '',
        description: '',
        required: false,
        visible: true,
        options: [],
      },
    ]);
  };

  const updateField = (id: string, patch: Partial<BuilderField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Form heading / name rakhnuhola.');
      return;
    }
    if (fields.length === 0) {
      setError('Kamti ma 1 ota field rakhnuhola.');
      return;
    }

    try {
      setSaving(true);
      setError(null);

      // Image/File field cha bhane SQL le login_required=true expect garcha
      const hasFileField = fields.some(
        (f) => f.visible && (f.field_type === 'image' || f.field_type === 'file')
      );

      const payload = {
        id: initialForm?.id || makeUuid(),
        organizer_id: organizerId,
        title: title.trim(),
        event_name: eventName.trim(),
        description: description.trim(),
        cover_image: coverImage.trim(),
        payment_qr_url: paymentQrUrl.trim(),
        registration_fee: Number(registrationFee) || 0,
        status,
        start_date: initialForm?.start_date || '',
        end_date: endDate ? new Date(endDate).toISOString() : '',
        max_registrations: maxRegistrations ? Number(maxRegistrations) : '',
        fields: fields.map((f) => ({
          ...f,
          label: f.label.trim() || 'Untitled Field',
          options:
            ['select', 'radio', 'checkboxes'].includes(f.field_type) && f.options.length === 0
              ? ['Option 1', 'Option 2']
              : f.options,
        })),
        settings: {
          login_required: hasFileField ? true : Boolean(initialForm?.settings?.login_required),
          multiple_submissions: Boolean(initialForm?.settings?.multiple_submissions ?? false),
          submit_text: 'Submit Registration',
          success_message:
            'Registration submitted successfully! Organizer will verify your payment soon.',
        },
      };

      const { error: rpcError } = await supabase.rpc('save_registration_form', {
        p_form: payload,
      });

      if (rpcError) throw rpcError;
      onSaved();
    } catch (err: any) {
      setError(err.message || 'Failed to save form');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-white/10 bg-[#0d111a] p-5 md:p-7 space-y-6 text-white"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-xl font-bold">
            {initialForm ? 'Edit Registration Form' : 'Create Registration Form'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Configure banner, details, QR payment code, and active registration fields.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-slate-400 hover:text-white flex items-center gap-1"
        >
          <X className="w-4 h-4" /> Cancel
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Banner & Payment QR Row (Matching Screenshot 2) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Banner Upload */}
        <div className="rounded-xl border border-white/10 bg-[#121826] p-4">
          <div className="text-xs font-semibold text-slate-300 mb-3 flex items-center gap-1.5">
            <ImageIcon className="w-4 h-4 text-blue-400" />
            Tournament / Form Banner (Optional)
          </div>
          <label className="flex flex-col items-center justify-center h-36 rounded-xl border border-dashed border-white/15 hover:border-blue-500/50 bg-[#0b0f19] cursor-pointer overflow-hidden transition">
            {coverImage ? (
              <img src={coverImage} alt="Banner" className="w-full h-full object-cover" />
            ) : uploadingBanner ? (
              <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            ) : (
              <>
                <Upload className="w-5 h-5 text-blue-400 mb-2" />
                <span className="text-xs text-slate-400">Upload Banner Image</span>
              </>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file, 'banners', setCoverImage, setUploadingBanner);
              }}
            />
          </label>
          {coverImage && (
            <button
              type="button"
              onClick={() => setCoverImage('')}
              className="mt-2 text-xs text-red-400 hover:underline"
            >
              Remove banner
            </button>
          )}
        </div>

        {/* Payment QR Code Upload */}
        <div className="rounded-xl border border-white/10 bg-[#121826] p-4">
          <div className="text-xs font-semibold text-slate-300 mb-3 flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-emerald-400" />
            Payment QR Code (Optional)
          </div>
          <label className="flex flex-col items-center justify-center h-36 rounded-xl border border-dashed border-white/15 hover:border-emerald-500/50 bg-[#0b0f19] cursor-pointer overflow-hidden transition">
            {paymentQrUrl ? (
              <img src={paymentQrUrl} alt="Payment QR" className="h-full object-contain p-2" />
            ) : uploadingQr ? (
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
            ) : (
              <>
                <QrCode className="w-5 h-5 text-emerald-400 mb-2" />
                <span className="text-xs text-slate-400">Upload eSewa / Bank QR</span>
              </>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file, 'qrs', setPaymentQrUrl, setUploadingQr);
              }}
            />
          </label>
          {paymentQrUrl && (
            <button
              type="button"
              onClick={() => setPaymentQrUrl('')}
              className="mt-2 text-xs text-red-400 hover:underline"
            >
              Remove QR
            </button>
          )}
        </div>
      </div>

      {/* Heading / Name */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            Tournament / Form Heading *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Nepal Championship Cup 2026"
            className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            required
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            Form Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as any)}
            className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white focus:border-blue-500 focus:outline-none"
          >
            <option value="active">Active (Open)</option>
            <option value="draft">Draft (Hidden)</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      </div>

      {/* Registration Fee, Max Slots, Deadline */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            Registration Fee (NPR — Optional)
          </label>
          <input
            type="number"
            min="0"
            value={registrationFee}
            onChange={(e) => setRegistrationFee(e.target.value)}
            placeholder="0 for Free"
            className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            Max Player Slots (Optional)
          </label>
          <input
            type="number"
            min="1"
            value={maxRegistrations}
            onChange={(e) => setMaxRegistrations(e.target.value)}
            placeholder="Leave empty for unlimited"
            className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            Closing Date (Optional)
          </label>
          <input
            type="datetime-local"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Details / Rules */}
      <div>
        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
          Details / Rules (Optional)
        </label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Match rules, prize pool, schedule, or payment notes..."
          className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      {/* Quick Toggle Fields (Matching Screenshot 2 bottom checkboxes) */}
      <div>
        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-3">
          Active Registration Fields (Quick Toggle)
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() =>
              togglePreset(!presetName, setPresetName, 'Full Name', 'short_text', 'Enter your name')
            }
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition ${
              presetName
                ? 'border-blue-500/60 bg-blue-500/10 text-white'
                : 'border-white/10 bg-[#121826] text-slate-400'
            }`}
          >
            <CheckSquare className={`w-4 h-4 ${presetName ? 'text-blue-400' : 'text-slate-600'}`} />
            Name
          </button>

          <button
            type="button"
            onClick={() =>
              togglePreset(
                !presetIgn,
                setPresetIgn,
                'In-Game Name / ID',
                'short_text',
                'In-game username'
              )
            }
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition ${
              presetIgn
                ? 'border-blue-500/60 bg-blue-500/10 text-white'
                : 'border-white/10 bg-[#121826] text-slate-400'
            }`}
          >
            <CheckSquare className={`w-4 h-4 ${presetIgn ? 'text-blue-400' : 'text-slate-600'}`} />
            Ingame Name
          </button>

          <button
            type="button"
            onClick={() =>
              togglePreset(
                !presetPhone,
                setPresetPhone,
                'WhatsApp / Phone Number',
                'phone',
                '+977 98XXXXXXXX'
              )
            }
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition ${
              presetPhone
                ? 'border-blue-500/60 bg-blue-500/10 text-white'
                : 'border-white/10 bg-[#121826] text-slate-400'
            }`}
          >
            <CheckSquare
              className={`w-4 h-4 ${presetPhone ? 'text-blue-400' : 'text-slate-600'}`}
            />
            Phone / WhatsApp
          </button>

          <button
            type="button"
            onClick={() =>
              togglePreset(
                !presetPaymentSs,
                setPresetPaymentSs,
                'Payment Screenshot (eSewa / Bank)',
                'image',
                '',
                'Scan QR and upload payment screenshot'
              )
            }
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition ${
              presetPaymentSs
                ? 'border-emerald-500/60 bg-emerald-500/10 text-white'
                : 'border-white/10 bg-[#121826] text-slate-400'
            }`}
          >
            <CheckSquare
              className={`w-4 h-4 ${presetPaymentSs ? 'text-emerald-400' : 'text-slate-600'}`}
            />
            Payment SS & QR
          </button>
        </div>
      </div>

      {/* Custom Fields Editor */}
      <div className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Form Questions ({fields.length})
          </span>
          <button
            type="button"
            onClick={addCustomField}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" /> Add Custom Question
          </button>
        </div>

        <div className="space-y-3">
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="rounded-xl border border-white/10 bg-[#121826] p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
              <div className="md:col-span-5">
                <input
                  type="text"
                  value={field.label}
                  onChange={(e) => updateField(field.id, { label: e.target.value })}
                  placeholder={`Question #${idx + 1} label`}
                  className="w-full rounded-lg border border-white/10 bg-[#0b0f19] px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="md:col-span-3">
                <select
                  value={field.field_type}
                  onChange={(e) =>
                    updateField(field.id, { field_type: e.target.value as FieldType })
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#0b0f19] px-3 py-2 text-sm text-white"
                >
                  <option value="short_text">Short Text</option>
                  <option value="long_text">Long Text</option>
                  <option value="number">Number</option>
                  <option value="phone">Phone</option>
                  <option value="email">Email</option>
                  <option value="image">Screenshot / Image Upload</option>
                  <option value="select">Dropdown Select</option>
                  <option value="yes_no">Yes / No</option>
                </select>
              </div>
              <div className="md:col-span-3 flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) => updateField(field.id, { required: e.target.checked })}
                  />
                  Required
                </label>
              </div>
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => removeField(field.id)}
                  className="text-slate-400 hover:text-red-400 p-1"
                  title="Delete field"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {['select', 'radio', 'checkboxes'].includes(field.field_type) && (
                <div className="md:col-span-12">
                  <input
                    type="text"
                    value={field.options.join(', ')}
                    onChange={(e) =>
                      updateField(field.id, {
                        options: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Options comma-separated (e.g. Solo, Duo, Squad)"
                    className="w-full rounded-lg border border-white/10 bg-[#0b0f19] px-3 py-1.5 text-xs text-slate-200"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Submit */}
      <div className="flex justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-white/10 px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/5"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Publish Form
        </button>
      </div>
    </form>
  );
}
