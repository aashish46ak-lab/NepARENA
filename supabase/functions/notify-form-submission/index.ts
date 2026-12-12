/**
 * NepARENA — form submission email notifications (DB webhook target).
 *
 * Wire it as a Supabase Database Webhook on:
 *   - INSERT on public.form_submissions  -> "Registration received (Pending)"
 *   - UPDATE on public.form_submissions  -> "Payment confirmed" when
 *     payment_status changes to 'paid'
 *
 * Requires (optional): RESEND_API_KEY + NOTIFY_FROM_EMAIL secrets.
 * Without RESEND_API_KEY the function is a safe no-op (returns 200), so the
 * app keeps working; players still see the in-app confirmation screens and
 * /my-registrations status.
 *
 * Deploy:
 *   supabase functions deploy notify-form-submission
 *   supabase secrets set RESEND_API_KEY=... NOTIFY_FROM_EMAIL="NepARENA <notify@neparena.xyz>"
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

type WebhookPayload = {
  type?: string;
  record?: Record<string, unknown> | null;
  old_record?: Record<string, unknown> | null;
  table?: string;
};

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("NOTIFY_FROM_EMAIL") ?? "NepARENA <notify@neparena.xyz>";
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://neparena.xyz";

async function sendEmail(to: string, subject: string, text: string) {
  if (!RESEND_API_KEY) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM, to: [to], subject, text }),
  });
  return res.ok;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

serve(async (req: Request) => {
  // When the service-role key is configured (auto-injected in Supabase),
  // only the DB webhook (pg_net trigger) may invoke this function.
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (serviceKey) {
    const auth = req.headers.get("Authorization") ?? "";
    const apikey = req.headers.get("apikey") ?? "";
    if (auth !== `Bearer ${serviceKey}` && apikey !== serviceKey) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401 });
    }
  }

  let payload: WebhookPayload;
  try {
    payload = (await req.json()) as WebhookPayload;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "invalid json" }), { status: 400 });
  }

  const record = payload.record ?? {};
  const email = str(record.user_email);
  if (!email) return new Response(JSON.stringify({ ok: true, skipped: "no email" }));

  const isInsert = payload.type === "INSERT";
  const becamePaid =
    payload.type === "UPDATE" &&
    str(record.payment_status) === "paid" &&
    str(payload.old_record?.payment_status) !== "paid";

  if (!isInsert && !becamePaid) {
    return new Response(JSON.stringify({ ok: true, skipped: "not a notifiable event" }));
  }

  const subject = becamePaid
    ? "Payment confirmed — NepARENA registration"
    : "Registration received — payment pending";
  const text = becamePaid
    ? [
        "Your payment has been confirmed by the organizer.",
        "You can track your registration anytime at:",
        `${SITE_URL}/my-registrations`,
        "",
        "Good luck in the tournament!",
        "— NepARENA",
      ].join("\n")
    : [
        "We have received your registration form submission.",
        "Your payment status is Pending until the organizer approves it.",
        "You can track your submission anytime at:",
        `${SITE_URL}/my-registrations`,
        "",
        "If you find something wrong with your submission, please contact the administrator.",
        "— NepARENA",
      ].join("\n");

  const sent = await sendEmail(email, subject, text);
  return new Response(JSON.stringify({ ok: true, sent }), {
    headers: { "Content-Type": "application/json" },
  });
});
