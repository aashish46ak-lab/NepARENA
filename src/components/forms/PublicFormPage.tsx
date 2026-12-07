import React, { useEffect, useState } from 'react';
import { QrCode, Upload, CheckCircle2, Loader2, AlertCircle, Download } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

export function PublicFormPage({ formId }: { formId: string }) {
  const { user } = useAuth();
  const [form, setForm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [guestEmail, setGuestEmail] = useState('');
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error: fetchErr } = await supabase
        .from('forms')
        .select('*')
        .eq('id', formId)
        .single();
      if (fetchErr) setError('Form vetiyena wa closed bhaisakyo.');
      else setForm(data);
      setLoading(false);
    })();
  }, [formId]);

  // Payment Screenshot / Image Upload to 'form-uploads' bucket matching SQL regex
  const handleScreenshotUpload = async (fieldId: string, file: File) => {
    if (!user) {
      setError('Payment screenshot upload garna pahila Sign In garnuhola.');
      return;
    }
    try {
      setUploadingField(fieldId);
      setError(null);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const safeExt = ['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(ext) ? ext : 'png';
      // SQL policy regex: ^<uid>/<form_id>/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$
      const storagePath = `${user.id}/${formId}/${crypto.randomUUID().toLowerCase()}.${safeExt}`;

      const { error: upErr } = await supabase.storage
        .from('form-uploads')
        .upload(storagePath, file, { contentType: file.type });

      if (upErr) throw upErr;
      setAnswers((prev) => ({ ...prev, [fieldId]: storagePath }));
    } catch (err: any) {
      setError(err.message || 'Screenshot upload failed (Max 5MB PNG/JPG).');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);

      const { error: rpcErr } = await supabase.rpc('submit_registration_form', {
        p_form_id: formId,
        p_answers: answers,
        p_email: user?.email || guestEmail,
      });

      if (rpcErr) throw rpcErr;
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
      </div>
    );
  }

  if (!form) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl border border-white/10 bg-[#0d111a] p-8 text-center text-slate-300">
        {error || 'Form not found'}
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl border border-emerald-500/30 bg-[#0d111a] p-8 text-center text-white space-y-3">
        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
        <h2 className="text-xl font-bold">Registration Submitted!</h2>
        <p className="text-sm text-slate-300">
          {form.settings?.success_message ||
            'Tapai ko form ra payment screenshot safaltapurbak pathaiyeko chha.'}
        </p>
      </div>
    );
  }

  const fee = Number(form.registration_fee || 0);

  return (
    <div className="max-w-2xl mx-auto my-8 px-4">
      <div className="rounded-2xl border border-white/10 bg-[#0d111a] overflow-hidden text-white">
        {form.cover_image && (
          <img
            src={form.cover_image}
            alt={form.title}
            className="w-full h-48 sm:h-60 object-cover border-b border-white/10"
          />
        )}

        <div className="p-6 space-y-6">
          {/* Title & Fee Badge */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">{form.title}</h1>
              {form.description && (
                <p className="text-sm text-slate-300 mt-2 whitespace-pre-line">
                  {form.description}
                </p>
              )}
            </div>
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-1 text-xs font-bold text-emerald-300">
              {fee > 0 ? `Entry Fee: NPR ${fee}` : 'Free Entry'}
            </span>
          </div>

          {/* Payment QR Box (Shows automatically if Organizer uploaded QR) */}
          {form.payment_qr_url && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 flex flex-col sm:flex-row items-center gap-4">
              <div className="bg-white p-2 rounded-xl shrink-0">
                <img
                  src={form.payment_qr_url}
                  alt="Payment QR"
                  className="w-36 h-36 object-contain"
                />
              </div>
              <div className="space-y-1.5 text-center sm:text-left">
                <div className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-400">
                  <QrCode className="w-4 h-4" /> Scan & Pay {fee > 0 ? `NPR ${fee}` : ''}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  eSewa / Khalti / Mobile Banking bata mathi ko QR scan garera payment garnuhos ra
                  tala payment screenshot (SS) upload garnuhos.
                </p>
                <a
                  href={form.payment_qr_url}
                  download="payment-qr.png"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline pt-1"
                >
                  <Download className="w-3.5 h-3.5" /> Download QR Image
                </a>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!user && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Your Email *
                </label>
                <input
                  type="email"
                  required
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white"
                />
              </div>
            )}

            {(form.fields || [])
              .filter((f: any) => f.visible !== false)
              .map((field: any) => (
                <div key={field.id} className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-200">
                    {field.label} {field.required && <span className="text-red-400">*</span>}
                  </label>
                  {field.description && (
                    <p className="text-xs text-slate-400">{field.description}</p>
                  )}

                  {field.field_type === 'image' || field.field_type === 'file' ? (
                    <div>
                      <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/20 hover:border-blue-500 bg-[#121826] p-4 cursor-pointer">
                        {uploadingField === field.id ? (
                          <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                        ) : answers[field.id] ? (
                          <span className="text-xs text-emerald-400 font-medium">
                            Screenshot Uploaded ({answers[field.id].split('/').pop()})
                          </span>
                        ) : (
                          <>
                            <Upload className="w-5 h-5 text-blue-400 mb-1" />
                            <span className="text-xs text-slate-400">
                              Click to upload Payment Screenshot (PNG/JPG, Max 5MB)
                            </span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleScreenshotUpload(field.id, f);
                          }}
                        />
                      </label>
                    </div>
                  ) : field.field_type === 'long_text' ? (
                    <textarea
                      rows={3}
                      required={field.required}
                      placeholder={field.placeholder}
                      value={answers[field.id] || ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white"
                    />
                  ) : field.field_type === 'select' ? (
                    <select
                      required={field.required}
                      value={answers[field.id] || ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white"
                    >
                      <option value="">Select option...</option>
                      {(field.options || []).map((opt: string) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={
                        field.field_type === 'number'
                          ? 'number'
                          : field.field_type === 'email'
                            ? 'email'
                            : 'text'
                      }
                      required={field.required}
                      placeholder={field.placeholder}
                      value={answers[field.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [field.id]:
                            field.field_type === 'number'
                              ? Number(e.target.value)
                              : e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white"
                    />
                  )}
                </div>
              ))}

            <button
              type="submit"
              disabled={submitting || Boolean(uploadingField)}
              className="w-full rounded-xl bg-blue-600 hover:bg-blue-500 py-3 text-sm font-bold text-white disabled:opacity-50 mt-2"
            >
              {submitting ? 'Submitting...' : form.settings?.submit_text || 'Submit Registration'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
