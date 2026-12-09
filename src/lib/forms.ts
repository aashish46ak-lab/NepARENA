import { supabase } from "./supabase";
import { formSchema, validateAnswers, type RegistrationForm, type Answers } from "./forms-schema";
export type Registration = { id: string; form_id: string; user_id: string | null; user_email: string; submission_data: Answers; status: "pending" | "approved" | "rejected"; submitted_at: string; profile?: { username: string | null; full_name: string | null; avatar_url: string | null } };
export async function listForms(organizerId?: string, activeOnly = true): Promise<RegistrationForm[]> {
  // Do not join organizers here: anon SELECT on organizers fails when a policy
  // expression calls is_platform_super_admin() without EXECUTE for anon (42501).
  // Forms table is publicly readable for active/closed rows.
  let query = supabase
    .from("forms")
    .select("id, organizer_id, title, description, event_name, cover_image, status, start_date, end_date, max_registrations, settings, fields, registration_count, created_at, updated_at, payment_qr_url, registration_fee")
    .order("created_at", { ascending: false })
    .limit(100);
  if (organizerId) query = query.eq("organizer_id", organizerId);
  if (activeOnly) query = query.eq("status", "active");
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Forms are unavailable. Please try again later.");
  return (data ?? []) as RegistrationForm[];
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
    // Surface DB messages cleanly (e.g. already registered, closed, invalid attachment)
    throw new Error(msg.replace(/^.*error:\s*/i, "").slice(0, 300));
  }
  return String(data);
}
export async function uploadFormFile(file: File, formId: string, imageOnly: boolean) {
  const allowed = imageOnly ? ["image/png", "image/jpeg", "image/webp"] : ["application/pdf", "image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error("Use a PDF, PNG, JPG or WebP under 5 MB");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in to upload an attachment");
  const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = `${user.id}/${formId}/${crypto.randomUUID().toLowerCase()}.${ext}`;
  const { error } = await supabase.storage.from("form-uploads").upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error("Attachment upload failed. Please try again.");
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
