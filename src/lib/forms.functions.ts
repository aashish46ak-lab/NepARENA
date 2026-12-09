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
 *
 * IMPORTANT: Do NOT join `organizers` here. Anon currently cannot SELECT
 * organizers because a policy expression calls is_platform_super_admin()
 * without EXECUTE granted to anon (returns 42501). Forms table alone is fine.
 * Organizer display fields are filled from the URL slug + form metadata.
 */
export const getPublicForm = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    const input = inputSchema.parse(data);
    const client = createPublicClient();

    // Forms only — no organizers join (avoids is_platform_super_admin permission error).
    const { data: form, error } = await client
      .from("forms")
      .select(
        "id, organizer_id, title, description, event_name, cover_image, status, start_date, end_date, max_registrations, settings, fields, registration_count, created_at, updated_at, payment_qr_url, registration_fee",
      )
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

    // Best-effort organizer lookup. If it fails (anon RLS), still show the form
    // using the slug from the URL so the page remains usable and shareable.
    let organizer: { name: string; slug: string; logo_url: string | null } = {
      name: form.event_name || input.slug.replace(/-/g, " "),
      slug: input.slug,
      logo_url: null,
    };

    try {
      const { data: org, error: orgError } = await client
        .from("organizers")
        .select("name, slug, logo_url, status")
        .eq("id", form.organizer_id)
        .maybeSingle();

      if (!orgError && org) {
        if (org.slug !== input.slug) {
          // Form belongs to a different organizer than the URL claims.
          return { form: null as RegistrationForm | null, unavailable: false };
        }
        if (!org.status || org.status === "active") {
          organizer = {
            name: org.name || organizer.name,
            slug: org.slug,
            logo_url: org.logo_url ?? null,
          };
        }
      }
      // If org is null / permission error, keep URL-slug fallback and show form.
    } catch (e) {
      console.warn("[getPublicForm] organizer lookup skipped", e);
    }

    const normalized: RegistrationForm = {
      ...(form as RegistrationForm),
      organizer,
    };

    return { form: normalized, unavailable: false };
  });
