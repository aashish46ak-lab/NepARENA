import { supabase } from "./supabase";
import { formSchema, validateAnswers, type RegistrationForm, type Answers } from "./forms-schema";
export type PaymentStatus = "pending" | "unpaid" | "paid";
export type Registration = { id: string; form_id: string; user_id: string | null; user_email: string; submission_data: Answers; status: "pending" | "approved" | "rejected"; payment_status?: PaymentStatus; submitted_at: string; profile?: { username: string | null; full_name: string | null; avatar_url: string | null } };
export async function listForms(organizerId?: string, activeOnly = true): Promise<RegistrationForm[]> {
  // Avoid embedding organizer joins (anon RLS can fail on policy helpers).
  // Hydrate slug in a second lightweight query so public form links work on home.
  let query = supabase
    .from("forms")
    .select("id, organizer_id, title, description, event_name, cover_image, status, start_date, end_date, max_registrations, settings, fields, registration_count, created_at, updated_at, payment_qr_url, registration_fee")
    .order("created_at", { ascending: false })
    .limit(100);
  if (organizerId) query = query.eq("organizer_id", organizerId);
  if (activeOnly) query = query.eq("status", "active");
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Forms are unavailable. Please try again later.");
  const rows = (data ?? []) as RegistrationForm[];
  const orgIds = [...new Set(rows.map((r) => r.organizer_id).filter(Boolean))];
  if (!orgIds.length) return rows;
  const { data: orgs } = await supabase
    .from("organizers")
    .select("id, slug, name, logo_url")
    .in("id", orgIds)
    .limit(100);
  if (!orgs?.length) return rows;
  const map = new Map(
    (orgs as { id: string; slug: string; name: string; logo_url: string | null }[]).map((o) => [o.id, o]),
  );
  return rows.map((r) => {
    const o = map.get(r.organizer_id);
    return o ? { ...r, organizer: { name: o.name, slug: o.slug, logo_url: o.logo_url } } : r;
  });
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
  const allowed = imageOnly ? ["image/png", "image/jpeg", "image/webp"] : ["application/pdf", "image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error("Invalid file (type or size > 5MB).");
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user?.id;
  if (!uid) throw new Error("Sign in required to upload files.");
  const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
  const path = `${uid}/${formId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("form-uploads").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message || "Upload failed");
  return path;
}
export async function listOrganizerForms(organizerId: string) { return listForms(organizerId, false); }
export async function deleteForm(id: string) {
  const { error } = await supabase.from("forms").delete().eq("id", id);
  if (error) throw new Error("Could not delete the form.");
}
export async function listRegistrations(formIds: string[]): Promise<Registration[]> {
  if (!formIds.length) return [];
  const { data, error } = await supabase.from("form_submissions").select("*").in("form_id", formIds).order("submitted_at", { ascending: false }).limit(1000);
  if (error) throw new Error("Registrations are unavailable.");
  const rows = (data ?? []) as Registration[];
  const ids = [...new Set(rows.map(r => r.user_id).filter((x): x is string => !!x))];
  if (ids.length) {
    const { data: profiles } = await supabase.from("public_members").select("id,username,full_name,avatar_url").in("id", ids);
    const map = new Map((profiles ?? []).map((p: { id: string; username: string | null; full_name: string | null; avatar_url: string | null }) => [p.id, p]));
    rows.forEach(r => { if (r.user_id) r.profile = map.get(r.user_id); });
  }
  return rows;
}
export async function setRegistrationStatus(id: string, status: "pending" | "approved" | "rejected") {
  const { error } = await supabase.from("form_submissions").update({ status }).eq("id", id);
  if (error) throw new Error("Could not update the registration.");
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
export const DB_SETUP_HINT =
  "This needs a database update: run supabase-setup/60-organizer-isolation-forms-hardening.sql in the Supabase SQL Editor.";

function isMissingSchema(detail: string): boolean {
  return /42703|PGRST202|PGRST205|does not exist|Could not find the (table|function|column)|schema cache/i.test(detail);
}

async function callerIsFormStaff(formId: string): Promise<boolean> {
  const { data: sess } = await supabase.auth.getUser();
  const uid = sess.user?.id;
  if (!uid) return false;
  const { data: form } = await supabase.from("forms").select("organizer_id").eq("id", formId).maybeSingle();
  const orgId = (form as { organizer_id?: string } | null)?.organizer_id;
  if (!orgId) return false;
  const { data: member } = await supabase
    .from("organizer_members")
    .select("role")
    .eq("organizer_id", orgId)
    .eq("user_id", uid)
    .maybeSingle();
  return !!member;
}

export async function setPaymentStatus(id: string, payment_status: PaymentStatus) {
  // Payment approval is organizer/admin-only. Preferred path is the
  // ownership-checked RPC (migration 60). On a pre-migration database
  // (view-only mode, RPC missing) we fall back to a direct update ONLY
  // after verifying the caller is staff of the submission's organizer;
  // RLS still decides. If the payment_status column itself is absent,
  // surface a friendly setup message instead of a cryptic DB error.
  const normalized: PaymentStatus = payment_status === "unpaid" ? "pending" : payment_status;
  const { error: rpcError } = await supabase.rpc("set_submission_payment_status", {
    p_submission_id: id,
    p_payment_status: normalized,
  });
  if (!rpcError) return;

  const { data: sub } = await supabase.from("form_submissions").select("form_id").eq("id", id).maybeSingle();
  const formId = (sub as { form_id?: string } | null)?.form_id;
  if (formId && (await callerIsFormStaff(formId))) {
    const { data, error } = await supabase
      .from("form_submissions")
      .update({ payment_status: normalized })
      .eq("id", id)
      .select("id");
    if (!error && data?.length) return;
    if (error && isMissingSchema(`${error.code ?? ""} ${error.message}`)) {
      throw new Error(`Payment tracking is not enabled yet. ${DB_SETUP_HINT}`);
    }
    if (!error && !data?.length) throw new Error("You are not allowed to change this payment status.");
    if (error) throw new Error(error.message || "Could not update payment status.");
  }

  if (isMissingSchema(`${rpcError.code ?? ""} ${rpcError.message}`)) {
    throw new Error(`Payment tracking is not enabled yet. ${DB_SETUP_HINT}`);
  }
  throw new Error(rpcError.message || "Could not update payment status.");
}

/** True when this signed-in user already has an entry for the form. */
export async function hasSubmitted(formId: string, userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  const { count, error } = await supabase
    .from("form_submissions")
    .select("id", { count: "exact", head: true })
    .eq("form_id", formId)
    .eq("user_id", userId);
  if (error) return false;
  return (count ?? 0) > 0;
}

export type MyRegistration = Registration & {
  form_title?: string;
  form_fee?: number;
  form_org_slug?: string;
  form_org_name?: string;
};

/** The signed-in player's own submissions (RLS also restricts rows to self). */
export async function listMyRegistrations(userId: string): Promise<MyRegistration[]> {
  const { data, error } = await supabase
    .from("form_submissions")
    .select("*")
    .eq("user_id", userId)
    .order("submitted_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message || "Could not load your registrations.");
  const rows = (data ?? []) as MyRegistration[];
  const formIds = [...new Set(rows.map((r) => r.form_id))];
  if (!formIds.length) return rows;
  const { data: forms } = await supabase
    .from("forms")
    .select("id, title, registration_fee, organizer_id")
    .in("id", formIds);
  const byId = new Map((forms ?? []).map((f: { id: string }) => [f.id, f] as const));
  const orgIds = [...new Set((forms ?? []).map((f: { organizer_id: string }) => f.organizer_id).filter(Boolean))];
  const orgById = new Map<string, { slug: string; name: string }>();
  if (orgIds.length) {
    const { data: orgs } = await supabase.from("organizers").select("id, slug, name").in("id", orgIds);
    (orgs ?? []).forEach((o: { id: string; slug: string; name: string }) => orgById.set(o.id, o));
  }
  rows.forEach((r) => {
    const f = byId.get(r.form_id) as { title?: string; registration_fee?: number; organizer_id?: string } | undefined;
    if (f) {
      r.form_title = f.title;
      r.form_fee = Number(f.registration_fee ?? 0);
      const org = f.organizer_id ? orgById.get(f.organizer_id) : undefined;
      if (org) {
        r.form_org_slug = org.slug;
        r.form_org_name = org.name;
      }
    }
  });
  return rows;
}

/** Join the waitlist for a full form. Backed by `form_waitlist` (SQL 61). */
export async function joinWaitlist(formId: string, email: string, name?: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error("Please enter a valid email address.");
  const { data: sess } = await supabase.auth.getSession();
  const { error } = await supabase.from("form_waitlist").insert({
    form_id: formId,
    email: cleanEmail,
    name: name?.trim() || null,
    user_id: sess.session?.user?.id ?? null,
  });
  if (error) {
    if (isMissingSchema(`${error.code ?? ""} ${error.message}`)) {
      throw new Error("The waitlist is not enabled yet for this form. Please contact the organizer through the links above.");
    }
    if (/form_waitlist|duplicate|unique/i.test(error.message)) {
      throw new Error("You are already on the waitlist for this form.");
    }
    throw new Error(error.message || "Could not join the waitlist.");
  }
}

/** Count waitlist entries for a form (organizer staff only, via RLS). Returns null when unavailable. */
export async function waitlistCount(formId: string): Promise<number | null> {
  const { count, error } = await supabase
    .from("form_waitlist")
    .select("id", { count: "exact", head: true })
    .eq("form_id", formId);
  if (error) return null;
  return count ?? 0;
}

export async function adminInsertSubmission(formId: string, email: string, answers: Answers, payment_status: PaymentStatus = "pending") {
  const { data, error } = await supabase.rpc("admin_insert_form_submission", {
    p_form_id: formId,
    p_email: email,
    p_answers: answers,
    p_payment_status: payment_status,
  });
  if (!error) return String(data);

  // Pre-migration fallback (staff-verified, RLS still applies): insert
  // directly, retrying without payment_status when the column is absent.
  if (isMissingSchema(`${error.code ?? ""} ${error.message}`)) {
    if (!(await callerIsFormStaff(formId))) {
      throw new Error("Payments are not enabled yet and manual addition needs organizer staff access.");
    }
    const base = { form_id: formId, user_email: email, submission_data: answers, status: "pending" as const };
    let inserted = await supabase
      .from("form_submissions")
      .insert({ ...base, payment_status })
      .select("id")
      .single();
    if (inserted.error && isMissingSchema(`${inserted.error.code ?? ""} ${inserted.error.message}`)) {
      inserted = await supabase.from("form_submissions").insert(base).select("id").single();
    }
    if (inserted.error) throw new Error(inserted.error.message);
    return String((inserted.data as { id: string }).id);
  }

  throw new Error(error.message);
}
