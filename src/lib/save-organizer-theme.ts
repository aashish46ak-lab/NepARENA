import { supabase } from "./supabase";

export type OrgThemePayload = {
  /** Stable organizer slug. Required — never silently target another organizer. */
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  theme_id: string;
  primary_color: string;
  secondary_color: string;
};

/**
 * Persist organizer branding through the ownership-checked RPC.
 * The RPC (`admin_save_organizer_theme`) verifies `is_organizer_admin(org)`,
 * so one organizer can never write another organizer's banner/logo/theme.
 *
 * There is deliberately NO "first active organizer" fallback: a failed write
 * must surface as an error instead of silently editing somebody else's row.
 */
export async function saveOrganizerTheme(payload: OrgThemePayload): Promise<{ id: string }> {
  const slug = (payload.slug || "").trim();
  if (!slug) throw new Error("Organizer slug is required.");

  const rpc = await supabase.rpc("admin_save_organizer_theme", {
    p_slug: slug,
    p_name: payload.name,
    p_tagline: payload.tagline,
    p_description: payload.description,
    p_logo_url: payload.logo_url,
    p_banner_url: payload.banner_url,
    p_theme_id: payload.theme_id,
    p_primary_color: payload.primary_color,
    p_secondary_color: payload.secondary_color,
  });

  if (!rpc.error && rpc.data) {
    const id =
      typeof rpc.data === "string" ? rpc.data : (rpc.data as { id?: string })?.id;
    if (id) return { id };
  }

  // RPC not deployed yet: still scope the update to this exact slug + owner check.
  const { data: session } = await supabase.auth.getUser();
  if (!session.user) throw new Error("Sign in required to save organizer branding.");

  const { data: org, error: readError } = await supabase
    .from("organizers")
    .select("id, owner_user_id")
    .eq("slug", slug)
    .maybeSingle();

  if (readError) throw new Error(readError.message);
  if (!org) throw new Error("Organizer not found.");

  const { data: membership, error: memberError } = await supabase
    .from("organizer_members")
    .select("role")
    .eq("organizer_id", org.id)
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (memberError) throw new Error(memberError.message);

  const allowed =
    org.owner_user_id === session.user.id ||
    ["owner", "admin"].includes(String(membership?.role ?? ""));
  if (!allowed) throw new Error("You are not an owner/admin of this organizer.");

  const { error } = await supabase
    .from("organizers")
    .update({
      name: payload.name,
      tagline: payload.tagline,
      description: payload.description,
      logo_url: payload.logo_url,
      banner_url: payload.banner_url,
      theme_id: payload.theme_id,
      primary_color: payload.primary_color,
      secondary_color: payload.secondary_color,
      updated_at: new Date().toISOString(),
    } as never)
    .eq("id", org.id)
    .eq("slug", slug);

  if (error) {
    const msg = error.message || "Unknown error";
    if (msg.includes("theme_id") || msg.includes("column")) {
      throw new Error(
        "Database is missing organizer theme columns — run supabase-setup/60-organizer-multitenant-hardening.sql.",
      );
    }
    throw new Error(msg);
  }
  return { id: org.id as string };
}
