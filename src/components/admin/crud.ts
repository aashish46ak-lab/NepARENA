import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";

type CrudOpts = {
  order?: { column: string; ascending?: boolean }[];
  invalidate?: string[];
  /** Equality filters applied to list queries (tenant scope) */
  eq?: Record<string, string | number | boolean | null>;
};

async function getCurrentOrganizerId(userId: string): Promise<string | null> {
  const { data: membership, error: membershipError } = await supabase
    .from("organizer_members")
    .select("organizer_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (membershipError && membershipError.code !== "42P01") {
    throw new Error(membershipError.message);
  }
  if (membership?.organizer_id) return membership.organizer_id;

  // Owners may exist in organizers without a membership row on older databases.
  const { data: owned, error: ownedError } = await supabase
    .from("organizers")
    .select("id")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (ownedError) throw new Error(ownedError.message);
  return owned?.id ?? null;
}

export function useCrud<T extends { id: string }>(table: string, opts?: CrudOpts) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();
  const { user } = useAuth();
  const invalidate = () => (opts?.invalidate ?? [table]).forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const eqKey = JSON.stringify(opts?.eq ?? {});

  const reload = useCallback(async () => {
    setLoading(true);
    let q = supabase.from(table).select("*");
    if (opts?.eq) {
      for (const [col, val] of Object.entries(opts.eq)) {
        if (val === null) q = q.is(col, null);
        else q = q.eq(col, val);
      }
    }
    for (const o of opts?.order ?? [{ column: "created_at", ascending: false }]) {
      q = q.order(o.column, { ascending: o.ascending ?? false });
    }
    const { data, error } = await q;
    if (error) toast.error(error.message);
    setRows((data ?? []) as T[]);
    setLoading(false);
  }, [table, eqKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = async (values: Partial<T>) => {
    let payload: Record<string, unknown> = { ...values };

    // Tournament INSERT policy requires organizer_id to identify the tenant.
    // The create dialog does not collect it, so resolve the signed-in user's
    // organizer membership before sending the row to PostgREST.
    if (table === "tournaments" && !payload.organizer_id) {
      if (!user?.id) {
        toast.error("Sign in with an organizer account to create a tournament.");
        return null;
      }
      try {
        const organizerId = await getCurrentOrganizerId(user.id);
        if (!organizerId) {
          toast.error("Your account is not assigned to an organizer. Ask an organizer owner to add you to their team.");
          return null;
        }
        payload = { ...payload, organizer_id: organizerId };
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not determine your organizer.");
        return null;
      }
    }

    const { data, error } = await supabase.from(table).insert(payload as never).select().single();
    if (error) {
      toast.error(error.message);
      return null;
    }
    toast.success("Created");
    invalidate();
    await reload();
    return data as T;
  };
  const update = async (id: string, values: Partial<T>) => {
    const { error } = await supabase.from(table).update(values as never).eq("id", id);
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success("Saved");
    invalidate();
    await reload();
    return true;
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success("Deleted");
    invalidate();
    await reload();
    return true;
  };
  return { rows, loading, reload, create, update, remove };
}
