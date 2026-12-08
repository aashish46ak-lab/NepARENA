import { z } from "zod";

export const fieldTypes = ["short_text", "long_text", "number", "email", "phone", "select", "radio", "checkboxes", "date", "file", "image", "url", "yes_no", "heading", "info"] as const;
export type FieldType = typeof fieldTypes[number];
export const fieldSchema = z.object({
  id: z.string().uuid(), field_type: z.enum(fieldTypes), label: z.string().trim().min(1).max(150),
  placeholder: z.string().max(200).default(""), description: z.string().max(1000).default(""),
  required: z.boolean().default(false), visible: z.boolean().default(true),
  options: z.array(z.string().trim().min(1).max(150)).max(100).default([]),
  min_length: z.number().int().min(0).max(10000).nullable().default(null),
  max_length: z.number().int().min(1).max(10000).nullable().default(null),
  min_number: z.number().finite().nullable().default(null), max_number: z.number().finite().nullable().default(null),
  default_value: z.string().max(10000).default(""),
}).superRefine((f, ctx) => {
  if (f.min_length !== null && f.max_length !== null && f.min_length > f.max_length) ctx.addIssue({ code: "custom", message: "Minimum length exceeds maximum", path: ["min_length"] });
  if (f.min_number !== null && f.max_number !== null && f.min_number > f.max_number) ctx.addIssue({ code: "custom", message: "Minimum exceeds maximum", path: ["min_number"] });
  if (["select", "radio", "checkboxes"].includes(f.field_type) && !f.options.length) ctx.addIssue({ code: "custom", message: "Add at least one option", path: ["options"] });
});
export type FormField = z.infer<typeof fieldSchema>;
export const formSchema = z.object({
  id: z.string().uuid(), organizer_id: z.string().uuid(), title: z.string().trim().min(1).max(150),
  description: z.string().max(3000), event_name: z.string().max(150),
  cover_image: z.union([z.literal(""), z.string().url().max(2000).refine(v => v.startsWith("https://"), "Use an HTTPS image")]),
  payment_qr_url: z.union([z.literal(""), z.string().url().max(2000).refine(v => v.startsWith("https://"), "Use an HTTPS image")]).default(""),
  registration_fee: z.number().min(0).max(99999999.99).default(0),
  status: z.enum(["draft", "active", "closed"]), start_date: z.string().datetime().nullable(), end_date: z.string().datetime().nullable(),
  max_registrations: z.number().int().min(1).max(100000).nullable(),
  settings: z.object({ login_required: z.boolean(), multiple_submissions: z.boolean(), success_message: z.string().trim().min(1).max(1000), submit_text: z.string().trim().min(1).max(60) }),
  fields: z.array(fieldSchema).min(1).max(50),
}).superRefine((f, ctx) => {
  if (f.start_date && f.end_date && new Date(f.start_date) >= new Date(f.end_date)) ctx.addIssue({ code: "custom", message: "End date must be after start date", path: ["end_date"] });
  if (new Set(f.fields.map(x => x.id)).size !== f.fields.length) ctx.addIssue({ code: "custom", message: "Duplicate field IDs", path: ["fields"] });
});
export type RegistrationForm = z.infer<typeof formSchema> & { registration_count?: number; organizer?: { name: string; slug: string; logo_url: string | null }; created_at?: string };
export type Answers = Record<string, string | number | boolean | string[]>;
export function formNeedsLogin(fields: FormField[], current = false) {
  return current || fields.some((field) => field.visible && (field.field_type === "image" || field.field_type === "file"));
}
export function validateAnswers(fields: FormField[], input: Answers): Answers {
  const result: Answers = {};
  for (const f of fields) {
    if (!f.visible || ["heading", "info"].includes(f.field_type)) continue;
    const value = input[f.id];
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
      if (f.required) throw new Error(`${f.label} is required`);
      continue;
    }
    if (f.field_type === "number") {
      const n = z.number().finite().parse(typeof value === "string" ? Number(value) : value);
      if ((f.min_number !== null && n < f.min_number) || (f.max_number !== null && n > f.max_number)) throw new Error(`${f.label} is outside the allowed range`);
      result[f.id] = n;
    } else if (f.field_type === "yes_no") result[f.id] = z.boolean().parse(value);
    else if (f.field_type === "checkboxes") {
      const list = z.array(z.string()).max(100).parse(value);
      if (list.some(x => !f.options.includes(x))) throw new Error(`Invalid ${f.label} option`);
      result[f.id] = list;
    } else {
      let text = z.string().max(10000).parse(value).trim();
      if ((f.min_length !== null && text.length < f.min_length) || text.length > (f.max_length ?? 10000)) throw new Error(`${f.label} has an invalid length`);
      if (f.field_type === "email") text = z.string().email(`${f.label}: invalid email`).max(255).parse(text).toLowerCase();
      if (f.field_type === "url") z.string().url().refine(v => /^https?:\/\//.test(v), "Use an http or https URL").parse(text);
      if (f.field_type === "phone" && !/^\+?[0-9 ()-]{7,25}$/.test(text)) throw new Error(`${f.label}: invalid phone number`);
      if (f.field_type === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text)))) throw new Error(`${f.label}: invalid date`);
      if (["radio", "select"].includes(f.field_type) && !f.options.includes(text)) throw new Error(`Invalid ${f.label} option`);
      if (["file", "image"].includes(f.field_type) && !/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\.(pdf|png|jpg|jpeg|webp)$/.test(text)) throw new Error(`${f.label}: invalid attachment`);
      result[f.id] = text;
    }
  }
  return result;
}
export function isFormOpen(form: Pick<RegistrationForm, "status" | "start_date" | "end_date" | "max_registrations" | "registration_count">, now = Date.now()) {
  return form.status === "active" && (!form.start_date || Date.parse(form.start_date) <= now) && (!form.end_date || Date.parse(form.end_date) > now) && (form.max_registrations === null || (form.registration_count ?? 0) < form.max_registrations);
}
export function emptyForm(organizerId: string): RegistrationForm {
  return {
    id: crypto.randomUUID(),
    organizer_id: organizerId,
    title: "",
    description: "",
    event_name: "",
    cover_image: "",
    payment_qr_url: "",
    registration_fee: 0,
    status: "draft",
    start_date: null,
    end_date: null,
    max_registrations: null,
    settings: {
      login_required: true,
      multiple_submissions: false,
      success_message: "Registration received. Thank you!",
      submit_text: "Register now",
    },
    fields: [emptyField()],
  };
}
export function emptyField(): FormField {
  return { id: crypto.randomUUID(), field_type: "short_text", label: "Display Name", placeholder: "", description: "", required: true, visible: true, options: [], min_length: null, max_length: null, min_number: null, max_number: null, default_value: "" };
}
