import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { RegistrationForm } from "./forms-schema";

const inputSchema = z.object({
  slug: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  id: z.string().uuid(),
});

type PublicFormInput = z.infer<typeof inputSchema>;

export const getPublicForm = createServerFn({ method: "GET" })
  .inputValidator((d: unknown): PublicFormInput => inputSchema.parse(d))
  .handler(async ({ data }: { data: PublicFormInput }) => {
    const key = "sb_publishable_H-A3XMZW18syaPUJCMk-yA_QhNZ8VQn";
    const client = createClient("https://jssexmnwpwjzkqxkevqf.supabase.co", key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: form, error } = await client
      .from("forms")
      .select("*, organizer:organizers!inner(name,slug,logo_url)")
      .eq("id", data.id)
      .eq("organizer.slug", data.slug)
      .maybeSingle();
    if (error) return { form: null as RegistrationForm | null, unavailable: true };
    return { form: (form as RegistrationForm | null) ?? null, unavailable: false };
  });
