import { supabase } from "./supabase";
import { notify } from "./notifications";
import { formSchema, validateAnswers, type RegistrationForm, type Answers } from "./forms-schema";

/** Payment status is independent of review status. Only organizers may set Paid. */
export type PaymentStatus = "pending" | "paid";

export type Registration = {
  id: string;
  form_id: string;
  user_id: string | null;
  user_email: string;
  submission_data: Answers;
  status: "pending" | "approved" | "rejected";
  payment_status?: PaymentStatus | null;
  submitted_at: string;
  profile?: { username: string | null; full_name: string | null; avatar_url: string | null };
};

export async function listForms(organizerId?: string, activeOnly = true): Promise<RegistrationForm[]> {
  let query = supabase
    .from("forms")
    .select(
      "id, organizer_id, title, description, event_name, cover_image, status, start_date, end_date, max_registrations, settings, fields, registration_count, created_at, updated_at, payment_qr_url, registration_fee",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (organizerId) query = query.eq("organizer_id", organizerId);
  if (activeOnly) query = query.eq("status", "active");
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Forms are unavailable. Please try again later.");
  const rows = (data ?? []) as RegistrationForm[];
  if (!rows.length) return rows;

  const orgIds = [...new Set(rows.map((r) => r.organizer_id).filter(Boolean))];
  if (!orgIds.length) return rows;

  const { data: orgs } = await supabase
    .from("organizers")
    .select("id, name, slug, logo_url")
    .in("id", orgIds)
    .eq("status", "active");
  const map = new Map(
    (orgs ?? []).map((o: { id: string; name: string; slug: string; logo_url: string | null }) => [
      o.id,
      { name: o.name, slug: o.slug, logo_url: o.logo_url },
    ]),
  );
  for (const row of rows) {
    const org = map.get(row.organizer_id);
    if (org) row.organizer = org;
  }
  return rows;
}

export async function saveForm(form: RegistrationForm) {
  const parsed = formSchema.parse(form);
  const { error } = await supabase.rpc("save_registration_form", { p_form: parsed });
  if (error) throw new Error(error.message);
}

export async function submitForm(form: RegistrationForm, answers: Answers, email: string) {
  const validated = validateAnswers(form.fields, answers);
  const { data, error } = await supabase.rpc("submit_registration_form", {
    p_form_id: form.id,
    p_answers: validated,
    p_email: email.trim(),
  });
  if (error) {
    const msg = error.message || "Submission failed";
    throw new Error(msg.replace(/^.*error:\s*/i, "").slice(0, 300));
  }
  return String(data);
}

export async function uploadFormFile(file: File, formId: string, imageOnly: boolean) {
  const allowed = imageOnly
    ? ["image/png", "image/jpeg", "image/webp"]
    : ["application/pdf", "image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error("Use a PDF, PNG, JPG or WebP under 5 MB");
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in to upload an attachment");
  const ext =
    file.type === "application/pdf" ? "pdf" : file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = `${user.id}/${formId}/${crypto.randomUUID().toLowerCase()}.${ext}`;
  const { error } = await supabase.storage
    .from("form-uploads")
    .upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error("Attachment upload failed. Please try again.");
  return path;
}

export async function listOrganizerForms(organizerId: string) {
  return listForms(organizerId, false);
}

export async function deleteForm(id: string) {
  const { error } = await supabase.from("forms").delete().eq("id", id);
  if (error) throw new Error("Could not delete the form.");
}

export async function listRegistrations(formIds: string[]): Promise<Registration[]> {
  if (!formIds.length) return [];
  const { data, error } = await supabase
    .from("form_submissions")
    .select("*")
    .in("form_id", formIds)
    .order("submitted_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error("Registrations are unavailable.");
  const rows = (data ?? []) as Registration[];
  for (const r of rows) {
    if (r.payment_status !== "paid") r.payment_status = "pending";
  }
  const ids = [...new Set(rows.map((r) => r.user_id).filter((x): x is string => !!x))];
  if (ids.length) {
    const { data: profiles } = await supabase
      .from("public_members")
      .select("id,username,full_name,avatar_url")
      .in("id", ids);
    const map = new Map(
      (profiles ?? []).map(
        (p: { id: string; username: string | null; full_name: string | null; avatar_url: string | null }) => [
          p.id,
          p,
        ],
      ),
    );
    rows.forEach((r) => {
      if (r.user_id) r.profile = map.get(r.user_id);
    });
  }
  return rows;
}

export async function setRegistrationStatus(id: string, status: "pending" | "approved" | "rejected") {
  const { data: row } = await supabase
    .from("form_submissions")
    .select("id, user_id, form_id, status")
    .eq("id", id)
    .maybeSingle();
  const { error } = await supabase.from("form_submissions").update({ status }).eq("id", id);
  if (error) throw new Error("Could not update the registration.");
  if (row?.user_id) {
    const title =
      status === "approved"
        ? "Form approved"
        : status === "rejected"
          ? "Form not approved"
          : "Form status updated";
    const body =
      status === "approved"
        ? "Your registration was approved by the organizer."
        : status === "rejected"
          ? "Your registration was not approved. You may submit again if the form is still open."
          : `Your registration is now ${status}.`;
    void notify({ userId: row.user_id, title, body, type: "info", link: "/", meta: { form_id: row.form_id, status } });
  }
}

export async function setPaymentStatus(id: string, payment_status: PaymentStatus) {
  const { data: row } = await supabase
    .from("form_submissions")
    .select("id, user_id, form_id")
    .eq("id", id)
    .maybeSingle();
  const { error } = await supabase.from("form_submissions").update({ payment_status }).eq("id", id);
  if (error) {
    throw new Error(
      error.message.includes("payment_status")
        ? "Payment status column is missing. Run the forms payment migration."
        : "Could not update payment status.",
    );
  }
  if (row?.user_id) {
    void notify({
      userId: row.user_id,
      title: payment_status === "paid" ? "Payment marked as paid" : "Payment set to pending",
      body:
        payment_status === "paid"
          ? "The organizer confirmed your payment."
          : "Your payment status was set back to pending.",
      type: "info",
      link: "/",
      meta: { form_id: row.form_id, payment_status },
    });
  }
}

export async function deleteRegistration(id: string) {
  const { error } = await supabase.from("form_submissions").delete().eq("id", id);
  if (error) throw new Error("Could not delete the registration.");
}

export async function attachmentLink(path: string) {
  const { data, error } = await supabase.storage.from("form-uploads").createSignedUrl(path, 600);
  if (error || !data) throw new Error("Attachment unavailable.");
  return data.signedUrl;
}

/** True only when user already has an approved entry. Pending/rejected can resubmit. */
export async function hasUserSubmittedForm(formId: string, userId?: string | null, email?: string | null) {
  if (!userId && !email) return false;
  let q = supabase
    .from("form_submissions")
    .select("id, status")
    .eq("form_id", formId)
    .eq("status", "approved")
    .limit(1);
  if (userId) q = q.eq("user_id", userId);
  else if (email) q = q.ilike("user_email", email.trim());
  const { data, error } = await q.maybeSingle();
  if (error) return false;
  return !!data;
}

export async function getPendingSubmissionId(formId: string, userId?: string | null, email?: string | null) {
  if (!userId && !email) return null;
  let q = supabase
    .from("form_submissions")
    .select("id, status")
    .eq("form_id", formId)
    .in("status", ["pending", "rejected"])
    .order("submitted_at", { ascending: false })
    .limit(1);
  if (userId) q = q.eq("user_id", userId);
  else if (email) q = q.ilike("user_email", email.trim());
  const { data } = await q.maybeSingle();
  return data?.id ? String(data.id) : null;
}
