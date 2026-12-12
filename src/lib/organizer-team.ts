import { supabase } from "./supabase";

export type OrganizerMemberRole = "owner" | "admin" | "moderator" | "editor" | "viewer";

export type OrganizerMember = {
  organizer_id: string;
  user_id: string;
  role: OrganizerMemberRole;
};

export type OrganizerTeamMember = OrganizerMember & {
  username?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
};

export async function listOrganizerTeam(
  organizerId: string,
): Promise<OrganizerTeamMember[]> {
  const { data: rpc, error } = await supabase.rpc("list_organizer_team", {
    p_organizer_id: organizerId,
  });
  if (!error && Array.isArray(rpc)) {
    return (rpc as OrganizerTeamMember[]).sort(
      (a, b) =>
        (({ owner: 0, admin: 1, moderator: 2, editor: 3, viewer: 4 } as Record<string, number>)[a.role] ?? 9) -
        (({ owner: 0, admin: 1, moderator: 2, editor: 3, viewer: 4 } as Record<string, number>)[b.role] ?? 9),
    );
  }

  const { data, error: tableError } = await supabase
    .from("organizer_members")
    .select("organizer_id, user_id, role")
    .eq("organizer_id", organizerId);
  if (tableError) throw new Error(tableError.message);
  const rows = (data ?? []) as OrganizerMember[];
  const ids = rows.map((r) => r.user_id);
  if (!ids.length) return [];
  const { data: profiles } = await supabase
    .from("public_members")
    .select("id, username, full_name, avatar_url")
    .in("id", ids);
  const map = new Map(
    (profiles ?? []).map((p: { id: string; username: string | null; full_name: string | null; avatar_url: string | null }) => [
      p.id,
      p,
    ]),
  );
  return rows.map((r) => {
    const p = map.get(r.user_id);
    return {
      ...r,
      username: p?.username ?? null,
      full_name: p?.full_name ?? null,
      avatar_url: p?.avatar_url ?? null,
    };
  });
}

export async function addOrganizerMember(params: {
  organizerId: string;
  userId: string;
  role: OrganizerMemberRole;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.from("organizer_members").upsert(
    {
      organizer_id: params.organizerId,
      user_id: params.userId,
      role: params.role,
    },
    { onConflict: "organizer_id,user_id" },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function updateOrganizerMemberRole(params: {
  organizerId: string;
  userId: string;
  role: OrganizerMemberRole;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error: rpcError } = await supabase.rpc("update_organizer_member_role", {
    p_organizer_id: params.organizerId,
    p_user_id: params.userId,
    p_role: params.role,
  });
  if (!rpcError) return { ok: true };

  const { error } = await supabase
    .from("organizer_members")
    .update({ role: params.role })
    .eq("organizer_id", params.organizerId)
    .eq("user_id", params.userId);
  if (error) return { ok: false, error: rpcError?.message || error.message };

  if (params.role === "owner") {
    await supabase
      .from("organizers")
      .update({ owner_user_id: params.userId })
      .eq("id", params.organizerId);
  }
  return { ok: true };
}

export async function removeOrganizerMember(params: {
  organizerId: string;
  userId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: owners } = await supabase
    .from("organizer_members")
    .select("user_id, role")
    .eq("organizer_id", params.organizerId)
    .eq("role", "owner");
  const ownerRows = owners ?? [];
  const isOwner = ownerRows.some((o) => o.user_id === params.userId);
  if (isOwner && ownerRows.length <= 1) {
    return { ok: false, error: "Cannot remove the only owner" };
  }

  const { error } = await supabase
    .from("organizer_members")
    .delete()
    .eq("organizer_id", params.organizerId)
    .eq("user_id", params.userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
