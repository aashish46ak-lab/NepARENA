import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { RegistrationForm } from "./forms-schema";

const inputSchema = z.object({
  slug: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  id: z.string().uuid(),
});

const SUPABASE_URL = "https://jssexmnwpwjzkqxkevqf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_H-A3XMZW18syaPUJCMk-yA_QhNZ8VQn";

export const getPublicForm = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    const input = inputSchema.parse(data);
    const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (headers.get("Authorization") === `Bearer ${SUPABASE_PUBLISHABLE_KEY}`) {
            headers.delete("Authorization");
          }
          headers.set("apikey", SUPABASE_PUBLISHABLE_KEY);
          return fetch(input, { ...init, headers });
        },
      },
    });
    const { data: form, error } = await client
      .from("forms")
      .select("*, organizer:organizers!inner(name,slug,logo_url)")
      .eq("id", input.id)
      .eq("organizer.slug", input.slug)
      .maybeSingle();
    if (error) return { form: null as RegistrationForm | null, unavailable: true };
    return { form: (form as RegistrationForm | null) ?? null, unavailable: false };
  });
