import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Download, Loader2, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { submitForm } from "@/lib/forms";
import { isFormOpen, type Answers, type RegistrationForm } from "@/lib/forms-schema";
import { FormFields } from "./FormFields";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { PlatformIcon } from "@/lib/platforms";
import { PublicParticipantsList } from "./PublicParticipantsList";
import { handleError, sanitizeEmail, validateUrl } from "@/lib/security";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";

function deviceKey(formId: string) {
  return `neparena_form_submitted_${formId}`;
}

function isPaymentSsField(field: { field_type: string; label: string; description?: string | null }) {
  if (field.field_type !== "image" && field.field_type !== "file") return false;
  return /payment|screenshot|ss|slip|esewa|khalti|receipt|qr/i.test(
    `${field.label} ${field.description || ""}`,
  );
}

function AlreadySubmittedView({ form }: { form: RegistrationForm }) {
  const orgId = form.organizer_id || (form.organizer as { id?: string } | undefined)?.id;
  const [links, setLinks] = useState<{ id: string; platform: string; label: string | null; url: string }[]>([]);
  useEffect(() => {
    if (!orgId) return;
    void (async () => {
      const { data } = await supabase
        .from("community_links")
        .select("id, platform, label, url")
        .eq("organizer_id", orgId)
        .order("sort_order", { ascending: true })
        .limit(12);
      setLinks((data as typeof links) ?? []);
    })();
  }, [orgId]);

  return (
    <div className="mx-auto my-12 max-w-xl space-y-4 rounded-2xl border border-emerald-500/30 bg-[#0d111a] p-8 text-center text-white">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
      <h2 className="text-xl font-bold">You've already submitted your form.</h2>
      <p className="text-sm text-slate-300">
        If you find something is wrong with your submission, please contact the admin.
      </p>
      {form.settings?.success_message ? (
        <p className="text-xs text-slate-500">{form.settings.success_message}</p>
      ) : null}
      {links.length > 0 ? (
        <div className="pt-2">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Contact / Social</p>
          <div className="flex flex-wrap justify-center gap-2">
            {links.map((l) => (
              <a
                key={l.id}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm font-medium capitalize hover:bg-white/[0.08]"
              >
                <PlatformIcon platform={l.platform} className="h-4 w-4" />
                {l.label || l.platform}
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PublicFormPage({ form, unavailable }: { form: RegistrationForm | null; unavailable: boolean }) {
  const { user } = useAuth();
  const [listMode, setListMode] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [guestEmail, setGuestEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payMode, setPayMode] = useState<"pay_later" | "pay_now">("pay_later");
  const [qrFullscreen, setQrFullscreen] = useState(false);

  useEffect(() => {
    if (!form?.id) return;
    try {
      if (localStorage.getItem(deviceKey(form.id)) === "1") setSubmitted(true);
    } catch {
      /* private mode */
    }
  }, [form?.id]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setListMode(q.get("view") === "list" || window.location.pathname.endsWith("/list"));
  }, []);

  if (listMode && form) {
    const orgName =
      (form.organizer as { slug?: string } | undefined)?.slug ||
      window.location.pathname.split("/")[1] ||
      "";
    return (
      <PublicParticipantsList
        formId={form.id}
        orgName={orgName}
        organizer={form.organizer as { name: string; logo_url?: string | null; slug: string } | undefined}
      />
    );
  }

  if (!form) {
    return (
      <div className="mx-auto my-12 max-w-xl rounded-2xl border border-white/10 bg-[#0d111a] p-8 text-center text-slate-300">
        {unavailable
          ? "This form is temporarily unavailable. Please try again later."
          : "Form not found or no longer available."}
      </div>
    );
  }

  if (submitted) {
    return <AlreadySubmittedView form={form} />;
  }

  const fee = Number(form.registration_fee || 0);
  const hasPayment = fee > 0 || !!form.payment_qr_url;
  const open = isFormOpen(form);
  const mustSignIn = form.settings.login_required && !user;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!open) return setError("Registration is closed.");
    if (mustSignIn) return setError("Please sign in to submit this registration.");
    try {
      if (localStorage.getItem(deviceKey(form.id)) === "1") {
        setSubmitted(true);
        return setError("This device has already submitted this form.");
      }
    } catch {
      /* ignore */
    }
    setSubmitting(true);
    try {
      const fields = form.fields.map((field) =>
        isPaymentSsField(field) && payMode === "pay_later"
          ? { ...field, required: false, visible: false }
          : field,
      );
      const payload = { ...answers };
      if (payMode === "pay_later") {
        form.fields.forEach((field) => {
          if (isPaymentSsField(field)) delete payload[field.id];
        });
      }
      const email = user?.email ? sanitizeEmail(user.email) : sanitizeEmail(guestEmail);
      if (!email) {
        setError("Please enter a valid email address.");
        setSubmitting(false);
        return;
      }
      await submitForm({ ...form, fields }, payload, email);
      try {
        localStorage.setItem(deviceKey(form.id), "1");
      } catch {
        /* ignore */
      }
      setSubmitted(true);
    } catch (submitError) {
      const msg = handleError(submitError, "PublicFormPage.handleSubmit");
      if (/already registered|already submitted/i.test(msg)) {
        try {
          localStorage.setItem(deviceKey(form.id), "1");
        } catch {
          /* ignore */
        }
        setSubmitted(true);
      }
      setError(msg);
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

  const paymentSection = hasPayment ? (
    <section className="space-y-3 rounded-xl border border-white/10 bg-[#121826] p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Payment</p>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/30 p-1">
        <button
          type="button"
          onClick={() => {
            setPayMode("pay_later");
            setQrFullscreen(false);
            setAnswers((prev) => {
              const next = { ...prev };
              form.fields.forEach((field) => {
                if (isPaymentSsField(field)) delete next[field.id];
              });
              return next;
            });
          }}
          className={cn(
            "rounded-lg px-3 py-2.5 text-sm font-bold transition",
            payMode === "pay_later" ? "bg-blue-600 text-white shadow" : "text-slate-400 hover:text-white",
          )}
        >
          Pay Later
        </button>
        <button
          type="button"
          onClick={() => setPayMode("pay_now")}
          className={cn(
            "rounded-lg px-3 py-2.5 text-sm font-bold transition",
            payMode === "pay_now" ? "bg-emerald-600 text-white shadow" : "text-slate-400 hover:text-white",
          )}
        >
          Pay Now
        </button>
      </div>
      {payMode === "pay_later" && (
        <p className="text-xs leading-relaxed text-slate-400">
          Submit now and pay later. Status stays <span className="font-semibold text-slate-200">Unpaid</span> until an
          organizer approves payment.
        </p>
      )}
      {payMode === "pay_now" && form.payment_qr_url && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
          <button
            type="button"
            onClick={() => setQrFullscreen(true)}
            className="rounded-xl bg-white p-2 ring-offset-2 ring-offset-[#0d111a] transition hover:ring-2 hover:ring-emerald-400"
            aria-label="Open QR full screen"
          >
            <img src={form.payment_qr_url} alt="Payment QR" className="h-40 w-40 object-contain" />
          </button>
          <p className="text-center text-xs text-slate-300">
            Tap QR for full screen · Scan with eSewa, Khalti, or mobile banking
            {fee > 0 ? ` (NPR ${fee})` : ""}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void downloadQr()} disabled={downloading}>
            {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Download QR
          </Button>
        </div>
      )}
      {payMode === "pay_now" && !form.payment_qr_url && fee > 0 && (
        <p className="text-xs text-amber-300/90">
          Fee is NPR {fee}. Organizer has not attached a QR yet — upload the payment screenshot below if available.
        </p>
      )}
    </section>
  ) : null;

  return (
    <div className="mx-auto my-8 max-w-2xl px-4">
      <ErrorBoundary
        fallback={
          <div className="mx-auto my-12 max-w-xl rounded-2xl border border-red-500/30 bg-red-500/10 p-8 text-center text-white">
            <h2 className="text-xl font-bold">Something went wrong</h2>
            <p className="mt-2 text-sm text-slate-300">The registration form encountered an error. Please refresh the page and try again.</p>
            <Button className="mt-4" onClick={() => window.location.reload()}>Reload page</Button>
          </div>
        }
      >
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111a] text-white">
          {form.cover_image && (
            <img src={form.cover_image} alt={form.title} className="h-48 w-full border-b border-white/10 object-cover sm:h-60" />
          )}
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
                {form.description && (
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-300">{form.description}</p>
                )}
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1 text-xs font-bold text-emerald-300">
                {fee > 0 ? `Entry Fee: NPR ${fee}` : "Free Entry"}
              </span>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
              <span>
                {form.registration_count ?? 0}
                {form.max_registrations !== null ? ` / ${form.max_registrations}` : ""} registered
              </span>
              {form.end_date && <span>Closes {new Date(form.end_date).toLocaleString()}</span>}
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!open ? (
              <div className="rounded-xl border border-white/10 bg-[#121826] p-5 text-center">
                <h2 className="font-semibold">Registration Closed</h2>
                <p className="mt-1 text-sm text-slate-400">This form is not accepting new entries right now.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {mustSignIn ? (
                  <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-4 text-center">
                    <p className="text-sm text-slate-300">Sign in to upload attachments and submit your verified entry.</p>
                    <Button asChild className="mt-3">
                      <Link to="/auth">Sign in to register</Link>
                    </Button>
                  </div>
                ) : !user ? (
                  <div>
                    <label htmlFor="guest-email" className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Your Email *
                    </label>
                    <input
                      id="guest-email"
                      type="email"
                      required
                      value={guestEmail}
                      onChange={(event) => setGuestEmail(event.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-white"
                    />
                  </div>
                ) : null}

                <FormFields
                  fields={form.fields.map((field) => {
                    if (!isPaymentSsField(field)) return field;
                    if (payMode === "pay_later") return { ...field, visible: false, required: false };
                    return { ...field, visible: true };
                  })}
                  answers={answers}
                  onChange={setAnswers}
                  formId={form.id}
                  preview={mustSignIn}
                />

                {paymentSection}

                <Button
                  type="submit"
                  disabled={submitting || mustSignIn}
                  className="mt-2 w-full btn-primary-high-contrast py-3 text-sm font-bold"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Submitting…
                    </>
                  ) : (
                    form.settings.submit_text
                  )}
                </Button>
              </form>
            )}
          </div>
        </div>
      </ErrorBoundary>

      {qrFullscreen && form.payment_qr_url && (
        <div
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/95 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment QR full screen"
        >
          <button
            type="button"
            onClick={() => setQrFullscreen(false)}
            className="absolute right-4 top-4 rounded-full border border-white/20 bg-white/10 p-2 text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
          <img src={form.payment_qr_url} alt="Payment QR" className="max-h-[70vh] max-w-full rounded-2xl bg-white p-4 object-contain" />
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button type="button" variant="secondary" onClick={() => void downloadQr()} disabled={downloading}>
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Download QR
            </Button>
            <Button type="button" variant="outline" onClick={() => setQrFullscreen(false)}>
              Close
            </Button>
          </div>
          {fee > 0 && <p className="mt-3 text-sm text-slate-300">Pay NPR {fee}</p>}
        </div>
      )}
    </div>
  );
}
