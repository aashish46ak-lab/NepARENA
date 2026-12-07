import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { RegistrationForm } from "./forms-schema";
// Public read uses the same existing account project, never a privileged key.
export const getPublicForm = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ slug: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const key = "sb_publishable_H-A3XMZW18syaPUJCMk-yA_QhNZ8VQn";
    const client = createClient("https://jssexmnwpwjzkqxkevqf.supabase.co", key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers); headers.delete("Authorization"); headers.set("apikey", key); return fetch(input, { ...init, headers });
    } } });
    const { data: form, error } = await client.from("forms").select("*, organizer:organizers!inner(name,slug,logo_url)").eq("id", data.id).eq("organizers.slug", data.slug).maybeSingle();
    if (error) return { form: null, unavailable: true };
    return { form: form as RegistrationForm | null, unavailable: false };
  });
