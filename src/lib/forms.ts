import { supabase } from "./supabase";
import { formSchema, validateAnswers, type RegistrationForm, type Answers } from "./forms-schema";
export type Registration = { id: string; form_id: string; user_id: string | null; user_email: string; submission_data: Answers; status: "pending" | "approved" | "rejected"; submitted_at: string; profile?: { username: string | null; full_name: string | null; avatar_url: string | null } };
export async function listForms(organizerId?: string, activeOnly = true): Promise<RegistrationForm[]> {
  let query = supabase.from("forms").select("*, organizer:organizers(name,slug,logo_url)").order("created_at", { ascending: false }).limit(100);
  if (organizerId) query = query.eq("organizer_id", organizerId);
  if (activeOnly) query = query.eq("status", "active");
  const { data, error } = await query;
  if (error) throw new Error("Forms are unavailable. Please try again later.");
  return (data ?? []) as RegistrationForm[];
}
export async function saveForm(form: RegistrationForm) {
  const parsed = formSchema.parse(form);
  const { error } = await supabase.rpc("save_registration_form", { p_form: parsed });
  if (error) throw new Error(error.message);
}
export async function submitForm(form: RegistrationForm, answers: Answers, email: string) {
  const validated = validateAnswers(form.fields, answers);
  const { data, error } = await supabase.rpc("submit_registration_form", { p_form_id: form.id, p_answers: validated, p_email: email.trim() });
  if (error) throw new Error(error.message);
  return String(data);
}
export async function uploadFormFile(file: File, formId: string, imageOnly: boolean) {
  const allowed = imageOnly ? ["image/png", "image/jpeg", "image/webp"] : ["application/pdf", "image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error("Use a PDF, PNG, JPG or WebP under 5 MB");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in to upload an attachment");
  const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = `${user.id}/${formId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("form-uploads").upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error("Attachment upload failed. Please try again.");
  return path;
}
