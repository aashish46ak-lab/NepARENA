import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, Download, Loader2, MessageCircle, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { hasSubmitted, joinWaitlist, submitForm } from "@/lib/forms";
import { absoluteUrl, formShareText, whatsappShareUrl } from "@/lib/share";
import { isFormOpen, type Answers, type RegistrationForm } from "@/lib/forms-schema";
import { FormFields } from "./FormFields";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { PlatformIcon } from "@/lib/platforms";
import { PublicParticipantsList } from "./PublicParticipantsList";
import { handleError, sanitizeEmail, validateUrl } from "@/lib/security";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { listOrganizerTeam } from "@/lib/organizer-team";
import { getOrCreateDm } from "@/lib/dm";
import { toast } from "sonner";

function deviceKey(formId: string) {
  return `neparena_form_submitted_${formId}`;
}

function isPaymentSsField(field: { field_type: string; label: string; description?: string | null }) {
  if (field.field_type !== "image" && field.field_type !== "file") return false;
  return /payment|screenshot|ss|slip|esewa|khalti|receipt|qr/i.test(
    `${field.label} ${field.description || ""}`,
  );
}

export function WhatsAppShareButton({ form, label = "Share on WhatsApp" }: { form: RegistrationForm; label?: string }) {
  const slug = form.organizer?.slug || window.location.pathname.split("/")[1] || "";
  const url = absoluteUrl(`/${slug}/forms/${form.id}`);
  return (
    <a
      href={whatsappShareUrl(formShareText(form.title, url, Number(form.registration_fee || 0)))}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
    >
      <MessageCircle className="h-4 w-4" />
      {label}
    </a>
  );
}

export function BackToOrganizerButton({ form }: { form: RegistrationForm }) {
  const slug = form.organizer?.slug || window.location.pathname.split("/")[1] || "";
  if (!slug) return null;
  const name = form.organizer?.name;
  return (
    <a
      href={`/o/${slug}`}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-semibold text-foreground shadow-sm transition hover:bg-muted"
    >
      <ArrowLeft className="h-4 w-4" />
      Back{name ? ` to ${name}` : ""}
    </a>
  );
}

function useCountdown(targetIso?: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!targetIso) return;
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, [targetIso]);
  if (!targetIso) return null;
  const diff = Date.parse(targetIso) - now;
  if (!Number.isFinite(diff) || diff <= 0) return "Closed";
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return days > 0 ? `${days}d ${hours}h left` : hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

function WaitlistPanel({ form }: { form: RegistrationForm }) {
  const { user } = useAuth();
  const [email, setEmail] = useState(user?.email ?? "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("form_waitlist")
      .select("id", { count: "exact", head: true })
      .limit(1)
      .then(({ error: probeError }) => {
        if (!cancelled) setAvailable(!probeError);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (available === false) {
    return (
      <div className="rounded-xl border border-border bg-muted/30 p-5 text-center">
        <h2 className="font-semibold">Slots are full</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          All {form.max_registrations} slots are taken. The waitlist opens once the organizer enables it — please check
          back later or contact them through the links on this page.
        </p>
      </div>
    );
  }
  if (done) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
        <h2 className="mt-2 font-semibold">You&apos;re on the waitlist</h2>
        <p className="mt-1 text-sm text-muted-foreground">If a slot opens, the organizer will contact you at {email}.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5">
      <h2 className="font-semibold">Slots are full</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        All {form.max_registrations} slots are taken. Join the waitlist and the organizer will reach out if someone drops out.
      </p>
      {error ? <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              await joinWaitlist(form.id, sanitizeEmail(email), name);
              setDone(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not join the waitlist.");
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name (optional)"
          className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
        />
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
        />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Join waitlist
        </Button>
      </form>
    </div>
  );
}

function SuccessView({ form }: { form: RegistrationForm }) {
  const { user } = useAuth();
  return (
    <div className="mx-auto my-12 max-w-xl space-y-4 rounded-2xl border border-emerald-500/30 bg-card p-8 text-center text-card-foreground shadow-sm">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
      <h2 className="text-xl font-bold">Registration received</h2>
      <p className="text-sm text-muted-foreground">
        Your entry for <span className="font-semibold text-foreground">{form.title}</span> has been submitted.
        Payment status is <span className="font-semibold text-foreground">Pending</span> until the organizer approves it —
        keep your payment screenshot ready if they ask for it.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        <WhatsAppShareButton form={form} />
        {user ? (
          <Button asChild variant="outline">
            <Link to="/my-registrations">Track my registration</Link>
          </Button>
        ) : (
          <Button asChild variant="outline">
            <Link to="/auth">Sign in to track it</Link>
          </Button>
        )}
      </div>
      <div className="flex justify-center">
        <BackToOrganizerButton form={form} />
      </div>
    </div>
  );
}

function AlreadySubmittedView({ form }: { form: RegistrationForm }) {
  const { user } = useAuth();
  const navigate = useNavigate();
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
    <div className="mx-auto my-12 max-w-xl space-y-4 rounded-2xl border border-emerald-500/30 bg-card p-8 text-center text-card-foreground shadow-sm">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
      <h2 className="text-xl font-bold">You&apos;ve already submitted your form.</h2>
      <p className="text-sm text-muted-foreground">
        If you find something is wrong with your submission, please contact the admin.
      </p>
      {form.settings?.success_message ? (
        <p className="text-xs text-muted-foreground">{form.settings.success_message}</p>
      ) : null}
      {links.length > 0 ? (
        <div className="pt-2">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contact / Social</p>
          <div className="flex flex-col gap-2 text-left">
            {links.map((l) => (
              <a
                key={l.id}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm font-medium transition hover:bg-muted"
              >
                <PlatformIcon platform={l.platform} className="h-5 w-5 shrink-0" />
                <span className="min-w-0 truncate capitalize">{l.label || l.platform}</span>
                <span className="ml-auto truncate text-[11px] text-muted-foreground">{l.url.replace(/^https?:\/\//, "")}</span>
              </a>
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        <WhatsAppShareButton form={form} label="Share this form" />
        {orgId ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void (async () => {
                if (!user) {
                  toast.message("Sign in to message the organizer");
                  void navigate({ to: "/auth" } as never);
                  return;
                }
                try {
                  const team = await listOrganizerTeam(orgId);
                  const contactId =
                    (team.find((m) => m.role === "owner") ?? team.find((m) => m.role === "admin"))?.user_id;
                  if (!contactId) {
                    toast.message("Organizer contact unavailable — use the links above");
                    return;
                  }
                  const convId = await getOrCreateDm(contactId);
                  if (convId) void navigate({ to: "/messages", search: { c: convId } } as never);
                  else void navigate({ to: "/messages", search: { with: contactId } } as never);
                } catch {
                  toast.error("Could not open conversation");
                }
              })();
            }}
          >
            <MessageCircle className="mr-1.5 h-4 w-4" /> Message organizer
          </Button>
        ) : null}
      </div>
      <div className="flex justify-center">
        <BackToOrganizerButton form={form} />
      </div>
    </div>
  );
}

export function PublicFormPage({ form, unavailable }: { form: RegistrationForm | null; unavailable: boolean }) {
  const { user } = useAuth();
  const countdown = useCountdown(form?.end_date);
  const [listMode, setListMode] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [guestEmail, setGuestEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payMode, setPayMode] = useState<"pay_later" | "pay_now">("pay_later");
  const [qrFullscreen, setQrFullscreen] = useState(false);

  useEffect(() => {
    if (!form?.id) return;
    let cancelled = false;
    try {
      if (localStorage.getItem(deviceKey(form.id)) === "1") setSubmitted(true);
    } catch {
      /* private mode */
    }
    // Authoritative guard: a signed-in player may already have submitted from
    // another device. RLS lets them read their own row only.
    if (user?.id) {
      void hasSubmitted(form.id, user.id).then((exists) => {
        if (!cancelled && exists) setSubmitted(true);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [form?.id, user?.id]);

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
      <div className="mx-auto my-12 max-w-xl rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
        {unavailable
          ? "This form is temporarily unavailable. Please try again later."
          : "Form not found or no longer available."}
      </div>
    );
  }

  if (submitted) {
    return justSubmitted ? <SuccessView form={form} /> : <AlreadySubmittedView form={form} />;
  }

  const fee = Number(form.registration_fee || 0);
  const hasPayment = fee > 0 || !!form.payment_qr_url;
  const open = isFormOpen(form);
  const nowTs = Date.now();
  const slotsFull =
    form.max_registrations !== null &&
    (form.registration_count ?? 0) >= form.max_registrations &&
    form.status === "active" &&
    (!form.start_date || Date.parse(form.start_date) <= nowTs) &&
    (!form.end_date || Date.parse(form.end_date) > nowTs);
  const slotsLeft = form.max_registrations !== null ? Math.max(0, form.max_registrations - (form.registration_count ?? 0)) : null;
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
      setJustSubmitted(true);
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
    <section className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payment</p>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-background/60 p-1">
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
            payMode === "pay_later" ? "bg-blue-600 text-white shadow" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Pay Later
        </button>
        <button
          type="button"
          onClick={() => setPayMode("pay_now")}
          className={cn(
            "rounded-lg px-3 py-2.5 text-sm font-bold transition",
            payMode === "pay_now" ? "bg-emerald-600 text-white shadow" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Pay Now
        </button>
      </div>
      {payMode === "pay_later" && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Submit now and pay later. Status stays <span className="font-semibold text-foreground">Pending</span> until an
          organizer approves payment.
        </p>
      )}
      {payMode === "pay_now" && form.payment_qr_url && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
          <button
            type="button"
            onClick={() => setQrFullscreen(true)}
            className="rounded-xl bg-white p-2 ring-offset-2 ring-offset-background transition hover:ring-2 hover:ring-emerald-400"
            aria-label="Open QR full screen"
          >
            <img src={form.payment_qr_url} alt="Payment QR" className="h-40 w-40 object-contain" />
          </button>
          <p className="text-center text-xs text-muted-foreground">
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
        <p className="text-xs text-amber-700 dark:text-amber-300/90">
          Fee is NPR {fee}. Organizer has not attached a QR yet — upload the payment screenshot below if available.
        </p>
      )}
    </section>
  ) : null;

  return (
    <div className="mx-auto my-8 max-w-2xl px-4">
      <div className="mb-4">
        <BackToOrganizerButton form={form} />
      </div>
      <ErrorBoundary
        fallback={
          <div className="mx-auto my-12 max-w-xl rounded-2xl border border-destructive/30 bg-destructive/10 p-8 text-center text-foreground">
            <h2 className="text-xl font-bold">Something went wrong</h2>
            <p className="mt-2 text-sm text-muted-foreground">The registration form encountered an error. Please refresh the page and try again.</p>
            <Button className="mt-4" onClick={() => window.location.reload()}>Reload page</Button>
          </div>
        }
      >
        <div className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground">
          {form.cover_image && (
            <img src={form.cover_image} alt={form.title} className="h-48 w-full border-b border-border object-cover sm:h-60" />
          )}
          <div className="space-y-6 p-5 sm:p-6">
            {form.organizer && (
              <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
                {form.organizer.logo_url ? (
                  <img src={form.organizer.logo_url} alt="" className="h-8 w-8 rounded-md object-cover" />
                ) : null}
                <span className="font-medium text-muted-foreground">{form.organizer.name}</span>
                {form.event_name ? <span className="text-muted-foreground">· {form.event_name}</span> : null}
              </div>
            )}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="break-words text-2xl font-bold">{form.title}</h1>
                {form.description && (
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-muted-foreground">{form.description}</p>
                )}
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {fee > 0 ? `Entry Fee: NPR ${fee}` : "Free Entry"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                {form.registration_count ?? 0}
                {form.max_registrations !== null ? ` / ${form.max_registrations}` : ""} registered
              </span>
              {slotsLeft !== null && slotsLeft > 0 ? (
                <span className={slotsLeft <= 5 ? "font-semibold text-amber-700 dark:text-amber-300" : undefined}>
                  {slotsLeft} slot{slotsLeft === 1 ? "" : "s"} left
                </span>
              ) : null}
              {form.end_date && countdown ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> {countdown} · Closes {new Date(form.end_date).toLocaleString()}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <WhatsAppShareButton form={form} />
              <Button asChild variant="outline" size="default">
                <a href={absoluteUrl(`/${form.organizer?.slug || window.location.pathname.split("/")[1] || ""}/forms/${form.id}/list`)}>
                  View participants list
                </a>
              </Button>
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!open ? (
              slotsFull ? (
                <WaitlistPanel form={form} />
              ) : (
                <div className="rounded-xl border border-border bg-muted/30 p-5 text-center">
                  <h2 className="font-semibold">Registration Closed</h2>
                  <p className="mt-1 text-sm text-muted-foreground">This form is not accepting new entries right now.</p>
                </div>
              )
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {mustSignIn ? (
                  <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-4 text-center">
                    <p className="text-sm text-muted-foreground">Sign in to upload attachments and submit your verified entry.</p>
                    <Button asChild className="mt-3">
                      <Link to="/auth">Sign in to register</Link>
                    </Button>
                  </div>
                ) : !user ? (
                  <div>
                    <label htmlFor="guest-email" className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Your Email *
                    </label>
                    <input
                      id="guest-email"
                      type="email"
                      required
                      value={guestEmail}
                      onChange={(event) => setGuestEmail(event.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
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
            className="absolute right-4 top-4 rounded-full border border-border bg-muted p-2 text-foreground"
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
          {fee > 0 && <p className="mt-3 text-sm text-muted-foreground">Pay NPR {fee}</p>}
        </div>
      )}
    </div>
  );
}
