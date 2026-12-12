import { useQuery } from "@tanstack/react-query";
import { Loader2, ClipboardList, ArrowLeft } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";

type Participant = {
  id: string;
  player_name: string;
  in_game_name: string;
  game_id: string;
  avatar_url: string | null;
  other: Record<string, unknown>;
  payment_status: string;
  submitted_at: string;
  user_id?: string | null;
  is_you?: boolean;
};

type Payload = {
  unavailable?: boolean;
  form: {
    id: string;
    title: string;
    event_name: string;
    description: string;
    cover_image: string;
    registration_fee: number;
    registration_count: number;
    organizer_id: string;
  };
  participants: Participant[];
};

function normalizeParticipant(raw: Record<string, unknown>): Participant {
  const other = (raw.other as Record<string, unknown>) || {};
  if (!Object.keys(other).length && raw.public_details) {
    other.details = raw.public_details;
  }
  const pickOther = (re: RegExp): string => {
    for (const [k, v] of Object.entries(other)) {
      if (re.test(k) && v != null && String(v).trim()) return String(v);
    }
    return "";
  };
  const ign = String(raw.in_game_name ?? "") || pickOther(/ign|in.?game/i);
  const gameId = String(raw.game_id ?? "") || pickOther(/game\s?id|\buid\b|player\s?id/i);
  let playerName = String(raw.player_name ?? "");
  // RPC may fall back to generic "Player 1/2" labels — prefer the name/IGN
  // the player actually submitted, then their platform profile name.
  if (!playerName.trim() || /^Player\s*\d*$/i.test(playerName.trim())) {
    playerName =
      ign ||
      pickOther(/full\s?name|display\s?name|^name$/i) ||
      pickOther(/name/i) ||
      playerName ||
      "Player";
  }
  return {
    id: String(raw.id ?? crypto.randomUUID()),
    player_name: playerName,
    in_game_name: ign,
    game_id: gameId,
    avatar_url: (raw.avatar_url as string) || (raw.profile as string) || null,
    other,
    payment_status: String(raw.payment_status ?? "Pending"),
    submitted_at: String(raw.submitted_at ?? new Date().toISOString()),
    user_id: (raw.user_id as string) || null,
    is_you: Boolean(raw.is_you),
  };
}

export function PublicParticipantsList({
  formId,
  orgName,
  organizer,
}: {
  formId: string;
  orgName: string;
  organizer?: { name: string; logo_url?: string | null; slug: string } | null;
}) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["public_form_participants", formId],
    queryFn: async (): Promise<Payload> => {
      const { data, error } = await supabase.rpc("list_public_form_participants", {
        p_form_id: formId,
      });
      if (error) {
        // Pre-migration database (RPC not deployed yet): show a friendly
        // unavailable state instead of an error page.
        if (/PGRST202|Could not find the function|does not exist/i.test(`${error.code ?? ""} ${error.message}`)) {
          return {
            unavailable: true,
            form: {
              id: formId,
              title: organizer?.name || "Registration",
              event_name: "",
              description: "",
              cover_image: "",
              registration_fee: 0,
              registration_count: 0,
              organizer_id: "",
            },
            participants: [],
          };
        }
        throw new Error(error.message);
      }

      // Accept both the new { form, participants } object and the legacy array.
      if (Array.isArray(data)) {
        return {
          form: {
            id: formId,
            title: organizer?.name || "Registration",
            event_name: "",
            description: "",
            cover_image: "",
            registration_fee: 0,
            registration_count: data.length,
            organizer_id: "",
          },
          participants: (data as Record<string, unknown>[]).map(normalizeParticipant),
        };
      }
      const payload = (data ?? {}) as { form?: Payload["form"]; participants?: Record<string, unknown>[] };
      return {
        form: (payload.form ?? {
          id: formId,
          title: "Registration",
          event_name: "",
          description: "",
          cover_image: "",
          registration_fee: 0,
          registration_count: 0,
          organizer_id: "",
        }) as Payload["form"],
        participants: (payload.participants ?? []).map(normalizeParticipant),
      };
    },
  });

  if (query.isPending) {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card px-6 py-12 text-center text-foreground">
        <ClipboardList className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Could not load participants</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {query.error instanceof Error ? query.error.message : "Please try again later."}
        </p>
        <a
          href={`/${orgName}/forms/${formId}`}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
        >
          <ArrowLeft className="h-4 w-4" /> Back to form
        </a>
      </div>
    );
  }

  const { form, participants, unavailable } = query.data;

  if (unavailable) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card px-6 py-12 text-center text-foreground">
        <ClipboardList className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Participant list isn&apos;t available yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This organizer hasn&apos;t enabled the public participant list yet. Check back soon, or register from the form page.
        </p>
        <a
          href={`/${orgName}/forms/${formId}`}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
        >
          <ArrowLeft className="h-4 w-4" /> Back to form
        </a>
      </div>
    );
  }
  const otherKeys = Array.from(
    new Set(participants.flatMap((p) => Object.keys(p.other || {}))),
  ).slice(0, 4);

  const isYou = (p: Participant) => !!(user?.id && (p.user_id === user.id || p.is_you));
  const paid = (p: Participant) => String(p.payment_status).toLowerCase() === "paid";

  return (
    <div className="mx-auto max-w-5xl px-3 py-6 text-foreground sm:px-4">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        {organizer?.logo_url ? (
          <img src={organizer.logo_url} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-border" />
        ) : (
          <div className="grid h-12 w-12 place-items-center rounded-full bg-muted text-sm font-bold">
            {(organizer?.name || "O").slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{organizer?.name || "Organizer"}</p>
          <h1 className="truncate text-xl font-bold">{form.event_name || form.title}</h1>
          <p className="text-xs text-muted-foreground">{participants.length} public participants</p>
        </div>
        <a
          href={`/${orgName}/forms/${formId}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-sky-600 hover:bg-muted dark:text-sky-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Form
        </a>
      </div>

      {participants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center">
          <p className="text-base font-semibold">Users are yet to submit</p>
          <p className="mt-1 text-sm text-muted-foreground">Published registrations will appear here.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-3 font-semibold">SN</th>
                  <th className="px-3 py-3 font-semibold">Profile</th>
                  <th className="px-3 py-3 font-semibold">Player Name</th>
                  <th className="px-3 py-3 font-semibold">In-game Name</th>
                  <th className="px-3 py-3 font-semibold">Game ID</th>
                  {otherKeys.map((k) => (
                    <th key={k} className="whitespace-nowrap px-3 py-3 font-semibold">{k}</th>
                  ))}
                  <th className="px-3 py-3 font-semibold">Payment Status</th>
                </tr>
              </thead>
              <tbody>
                {participants.map((p, i) => {
                  const you = isYou(p);
                  return (
                    <tr
                      key={p.id}
                      className={cn(
                        "border-t border-border",
                        you && "bg-sky-500/10 ring-1 ring-inset ring-sky-400/40",
                      )}
                    >
                      <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2.5">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src={p.avatar_url || undefined} alt="" />
                          <AvatarFallback className="text-[10px]">
                            {(p.player_name || "?").slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        {p.player_name}
                        {you ? <span className="ml-2 text-[10px] font-bold text-sky-600 dark:text-sky-400">YOU</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">{p.in_game_name || "—"}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{p.game_id || "—"}</td>
                      {otherKeys.map((k) => (
                        <td key={k} className="max-w-[8rem] truncate px-3 py-2.5 text-muted-foreground">
                          {String((p.other || {})[k] ?? "—")}
                        </td>
                      ))}
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold",
                            paid(p)
                              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300",
                          )}
                        >
                          {paid(p) ? "Paid" : "Pending"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 border-t border-border p-3 sm:hidden">
            {participants.map((p, i) => {
              const you = isYou(p);
              return (
                <div
                  key={p.id}
                  className={cn(
                    "rounded-xl border p-3",
                    you ? "border-sky-400/50 bg-sky-500/10" : "border-border bg-muted/30",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs tabular-nums text-muted-foreground">#{i + 1}</span>
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={p.avatar_url || undefined} alt="" />
                      <AvatarFallback className="text-[10px]">
                        {(p.player_name || "?").slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {p.player_name}
                        {you ? <span className="ml-1 text-[10px] text-sky-600 dark:text-sky-400">YOU</span> : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.in_game_name || "—"} · {p.game_id || "—"}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold",
                        paid(p)
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      {paid(p) ? "Paid" : "Pending"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-[11px] text-muted-foreground">
        Public list only — private contact and payment proof are hidden.
      </p>
    </div>
  );
}
