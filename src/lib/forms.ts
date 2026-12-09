import { supabase } from "./supabase";
import { formSchema, validateAnswers, type RegistrationForm, type Answers } from "./forms-schema";
export type Registration = { id: string; form_id: string; user_id: string | null; user_email: string; submission_data: Answers; status: "pending" | "approved" | "rejected"; submitted_at: string; profile?: { username: string | null; full_name: string | null; avatar_url: string | null } };
export async function listForms(organizerId?: string, activeOnly = true): Promise<RegistrationForm[]> {
  // Prefer a direct select; enrich with organizer slug/name via a second query so
  // cards on the platform home page stay clickable even without a join.
  let query = supabase
    .from("forms")
    .select("id, organizer_id, title, description, event_name, cover_image, status, start_date, end_date, max_registrations, settings, fields, registration_count, created_at, updated_at, payment_qr_url, registration_fee")
    .order("created_at", { ascending: false });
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
  const { data, error } = await supabase.from("forms").upsert(parsed).select().single();
  if (error) throw error;
  return data as RegistrationForm;
}
export async function getForm(id: string) {
  const { data, error } = await supabase.from("forms").select("*").eq("id", id).single();
  if (error) throw error;
  return data as RegistrationForm;
}
export async function listRegistrations(formIds: string[]) {
  if (!formIds.length) return [];
  const { data, error } = await supabase
    .from("form_registrations")
    .select("id, form_id, user_id, user_email, submission_data, status, submitted_at, profile:profiles(username, full_name, avatar_url)")
    .in("form_id", formIds)
    .order("submitted_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Registration[];
}
export async function submitForm(formId: string, email: string, answers: Answers, userId?: string | null) {
  const form = await getForm(formId);
  const validated = validateAnswers(form.fields, answers);
  const { data, error } = await supabase
    .from("form_registrations")
    .insert({
      form_id: formId,
      user_id: userId ?? null,
      user_email: email,
      submission_data: validated,
      status: "pending",
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}
export function isFormOpen(form: RegistrationForm) {
  if (form.status !== "active") return false;
  const now = Date.now();
  if (form.start_date && new Date(form.start_date).getTime() > now) return false;
  if (form.end_date && new Date(form.end_date).getTime() < now) return false;
  if (form.max_registrations != null && (form.registration_count ?? 0) >= form.max_registrations) return false;
  return true;
}
