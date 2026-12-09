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

function createPublicClient() {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        // Some runtimes attach Authorization: Bearer <publishable>; Supabase expects apikey.
        if (headers.get("Authorization") === `Bearer ${SUPABASE_PUBLISHABLE_KEY}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", SUPABASE_PUBLISHABLE_KEY);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

/**
 * Load a published registration form for the public page.
 * Uses a left join so organizer RLS cannot blank the whole row,
 * then verifies the slug matches an active organizer.
 */
export const getPublicForm = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    const input = inputSchema.parse(data);
    const client = createPublicClient();

    // Prefer published forms only (active or closed). Drafts stay private.
    const { data: form, error } = await client
      .from("forms")
      .select("*, organizer:organizers(name,slug,logo_url,status)")
      .eq("id", input.id)
      .in("status", ["active", "closed"])
      .maybeSingle();

    if (error) {
      console.error("[getPublicForm]", error.message);
      return { form: null as RegistrationForm | null, unavailable: true };
    }

    if (!form) {
      return { form: null as RegistrationForm | null, unavailable: false };
    }

    const organizer = form.organizer as
      | { name: string; slug: string; logo_url: string | null; status?: string }
      | null
      | undefined;

    // Enforce that the URL slug matches the form's organizer and that the org is active.
    if (
      !organizer ||
      organizer.slug !== input.slug ||
      (organizer.status && organizer.status !== "active")
    ) {
      return { form: null as RegistrationForm | null, unavailable: false };
    }

    // Normalize organizer shape expected by the UI (no status field required downstream).
    const normalized: RegistrationForm = {
      ...(form as RegistrationForm),
      organizer: {
        name: organizer.name,
        slug: organizer.slug,
        logo_url: organizer.logo_url ?? null,
      },
    };

    return { form: normalized, unavailable: false };
  });
