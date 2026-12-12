/**
 * Provides the current organizer scope for the reusable organizer dashboard.
 * Strict isolation:
 *  - selection is stored per user id (`neparena-active-organizer:<uid>`)
 *  - only organizers the signed-in user is actually a member/owner of are valid
 *  - no guest-wide "default organizer" fallback ever leaks another tenant's data
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  listOrganizerMemberships,
  type Organizer,
} from "@/lib/organizers";
import { useAuth } from "@/hooks/useAuth";

interface OrganizerContextValue {
  organizer: Organizer | null;
  organizerId: string | null;
  memberships: { organizer_id: string; role: string; organizer?: Organizer }[];
  loading: boolean;
  setOrganizerSlug: (slug: string) => Promise<void>;
  setOrganizerId: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const OrganizerContext = createContext<OrganizerContextValue | undefined>(undefined);

const STORAGE_PREFIX = "neparena-active-organizer:";

export function organizerStorageKey(userId: string) {
  return `${STORAGE_PREFIX}${userId}`;
}

export function OrganizerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [organizer, setOrganizer] = useState<Organizer | null>(null);
  const [memberships, setMemberships] = useState<OrganizerContextValue["memberships"]>([]);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const load = useCallback(async (slugOrId?: string) => {
    const currentUser = user;
    const run = ++requestId.current;
    setLoading(true);
    try {
      if (!currentUser?.id) {
        setMemberships([]);
        setOrganizer(null);
        return;
      }

      const rows = await listOrganizerMemberships(currentUser.id);
      if (run !== requestId.current) return;
      setMemberships(rows);

      if (!rows.length) {
        setOrganizer(null);
        return;
      }

      let stored: string | undefined = slugOrId;
      if (!stored) {
        try {
          stored = localStorage.getItem(organizerStorageKey(currentUser.id)) || undefined;
        } catch {
          stored = undefined;
        }
      }

      const match =
        rows.find((m) => m.organizer?.slug === stored) ??
        rows.find((m) => m.organizer_id === stored) ??
        rows[0];

      const org = match?.organizer ?? null;
      setOrganizer(org);
      if (org) {
        try {
          localStorage.setItem(organizerStorageKey(currentUser.id), org.slug);
          // Remove the legacy shared key that could leak between accounts.
          localStorage.removeItem("neparena-active-organizer-slug");
        } catch {
          /* ignore */
        }
      }
    } finally {
      if (run === requestId.current) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const setOrganizerSlug = useCallback(async (slug: string) => {
    await load(slug);
  }, [load]);

  const setOrganizerId = useCallback(async (id: string) => {
    await load(id);
  }, [load]);

  const value = useMemo(
    () => ({
      organizer,
      organizerId: organizer?.id ?? null,
      memberships,
      loading,
      setOrganizerSlug,
      setOrganizerId,
      refresh: () => load(organizer?.slug),
    }),
    [organizer, memberships, loading, setOrganizerSlug, setOrganizerId, load],
  );

  return (
    <OrganizerContext.Provider value={value}>{children}</OrganizerContext.Provider>
  );
}

export function useOrganizer() {
  const ctx = useContext(OrganizerContext);
  if (!ctx) {
    return {
      organizer: null,
      organizerId: null,
      memberships: [],
      loading: false,
      setOrganizerSlug: async () => {},
      setOrganizerId: async () => {},
      refresh: async () => {},
    } satisfies OrganizerContextValue;
  }
  return ctx;
}
