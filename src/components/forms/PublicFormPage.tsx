import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Download, Loader2, QrCode } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { submitForm } from "@/lib/forms";
import { isFormOpen, type Answers, type RegistrationForm } from "@/lib/forms-schema";
import { FormFields } from "./FormFields";
import { Button } from "@/components/ui/button";

export function PublicFormPage({ form, unavailable }: { form: RegistrationForm | null; unavailable: boolean }) {
  const { user } = useAuth();
  const [answers, setAnswers] = useState<Answers>({});
  const [guestEmail, setGuestEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!form) {
    return <div className="mx-auto my-12 max-w-xl rounded-2xl border border-white/10 bg-[#0d111a] p-8 text-center text-slate-300">{unavailable ? "This form is temporarily unavailable. Please try again later." : "Form not found or no longer available."}</div>;
  }

  if (submitted) {
    return <div className="mx-auto my-12 max-w-xl space-y-3 rounded-2xl border border-emerald-500/30 bg-[#0d111a] p-8 text-center text-white"><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" /><h2 className="text-xl font-bold">Registration Submitted!</h2><p className="text-sm text-slate-300">{form.settings.success_message}</p></div>;
  }

  const fee = Number(form.registration_fee || 0);
  const open = isFormOpen(form);
  const mustSignIn = form.settings.login_required && !user;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!open) return setError("Registration is closed.");
    if (mustSignIn) return setError("Please sign in to submit this registration.");
    setSubmitting(true);
    try {
      await submitForm(form, answers, user?.email ?? guestEmail);
      setSubmitted(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Submission failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const downloadQr = async () => {
    if (!form.payment_qr_url) return;
    setDownloading(true);
    setError(null);
    try {
      const response = await fetch(form.payment_qr_url);
      if (!response.ok) throw new Error("QR download failed");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${form.title.replace(/[^a-z0-9]+/gi, "-") || "payment"}-qr.png`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Could not download the QR. You can still scan it from this page.");
    } finally {
      setDownloading(false);
    }
  };

  return <div className="mx-auto my-8 max-w-2xl px-4">
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111a] text-white">
      {form.cover_image && <img src={form.cover_image} alt={form.title} className="h-48 w-full border-b border-white/10 object-cover sm:h-60" />}
      <div className="space-y-6 p-5 sm:p-6">
        {form.organizer && (
          <div className="flex items-center gap-2.5 text-sm text-slate-400">
            {form.organizer.logo_url ? (
              <img src={form.organizer.logo_url} alt="" className="h-8 w-8 rounded-md object-cover" />
            ) : null}
            <span className="font-medium text-slate-300">{form.organizer.name}</span>
            {form.event_name ? <span className="text-slate-500">· {form.event_name}</span> : null}
          </div>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold">{form.title}</h1>
            {form.description && <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-300">{form.description}</p>}
          </div>
          <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1 text-xs font-bold text-emerald-300">{fee > 0 ? `Entry Fee: NPR ${fee}` : "Free Entry"}</span>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
          <span>{form.registration_count ?? 0}{form.max_registrations !== null ? ` / ${form.max_registrations}` : ""} registered</span>
          {form.end_date && <span>Closes {new Date(form.end_date).toLocaleString()}</span>}
        </div>

        {form.payment_qr_url && <section className="flex flex-col items-center gap-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 sm:flex-row">
          <div className="shrink-0 rounded-xl bg-white p-2"><img src={form.payment_qr_url} alt="Payment QR" className="h-36 w-36 object-contain" /></div>
          <div className="space-y-2 text-center sm:text-left">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-400"><QrCode className="h-4 w-4" /> Scan &amp; Pay {fee > 0 ? `NPR ${fee}` : ""}</h2>
            <p className="text-xs leading-relaxed text-slate-300">Pay with eSewa, Khalti, or mobile banking using this QR, then upload the payment screenshot below.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void downloadQr()} disabled={downloading}>{downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download QR</Button>
          </div>
        </section>}

        {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300"><AlertCircle className="h-4 w-4 shrink-0" /><span>{error}</span></div>}

        {!open ? <div className="rounded-xl border border-white/10 bg-[#121826] p-5 text-center"><h2 className="font-semibold">Registration Closed</h2><p className="mt-1 text-sm text-slate-400">This form is not accepting new entries right now.</p></div> : <form onSubmit={handleSubmit} className="space-y-5">
          {mustSignIn ? <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-4 text-center"><p className="text-sm text-slate-300">Sign in to upload attachments and submit your verified entry.</p><Button asChild className="mt-3"><Link to="/auth">Sign in to register</Link></Button></div> : !user ? <div><label htmlFor="guest-email" className="mb-1.5 block text-xs font-semibold text-slate-300">Your Email *</label><input id="guest-email" type="email" required value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white" /></div> : null}

          <FormFields fields={form.fields} answers={answers} onChange={setAnswers} formId={form.id} preview={mustSignIn} />
          <Button type="submit" disabled={submitting || mustSignIn} className="mt-2 w-full bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50">{submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Submitting…</> : form.settings.submit_text}</Button>
        </form>}
      </div>
    </div>
  </div>;
}
