import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, ClipboardList, ArrowLeft } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

type Participant = {
  id: string;
  player_name: string;
  in_game_name: string;
  game_id: string;
  avatar_url: string | null;
  other: Record<string, unknown>;
  payment_status: string;
  submitted_at: string;
};

type Payload = {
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

export function PublicParticipantsList({
  formId,
  orgName,
  organizer,
}: {
  formId: string;
  orgName: string;
  organizer?: { name: string; logo_url?: string | null; slug: string } | null;
}) {
  const query = useQuery({
    queryKey: ["public_form_participants", formId],
    queryFn: async (): Promise<Payload> => {
      const { data, error } = await supabase.rpc("list_public_form_participants", {
        p_form_id: formId,
      });
      if (error) throw new Error(error.message);
      return data as Payload;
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
      <div className="mx-auto max-w-lg rounded-2xl border border-white/10 bg-[#0d111a] px-6 py-12 text-center text-slate-300">
        <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-500" />
        <h1 className="text-lg font-semibold text-white">Could not load participants</h1>
        <p className="mt-2 text-sm text-slate-400">
          {query.error instanceof Error ? query.error.message : "Please try again later."}
        </p>
        <Link
          to="/$orgName/forms/$formId"
          params={{ orgName, formId }}
          className="mt-4 inline-flex items-center gap-1.5 text-sm text-sky-400 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Back to form
        </Link>
      </div>
    );
  }

  const { form, participants } = query.data;
  const otherKeys = Array.from(
    new Set(participants.flatMap((p) => Object.keys(p.other || {}))),
  ).slice(0, 4);

  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-4 text-white sm:px-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link
          to="/$orgName/forms/$formId"
          params={{ orgName, formId }}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-white/10"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Form
        </Link>
        {organizer?.slug ? (
          <Link
            to="/o/$slug"
            params={{ slug: organizer.slug }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-white/10"
          >
            Organizer page
          </Link>
        ) : null}
      </div>

      <header className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-[#0d111a] p-4 sm:p-5">
        {organizer?.logo_url ? (
          <img
            src={organizer.logo_url}
            alt=""
            className="h-14 w-14 rounded-xl object-cover ring-1 ring-white/10"
          />
        ) : (
          <div className="grid h-14 w-14 place-items-center rounded-xl bg-white/5 text-lg font-bold text-slate-400">
            {(organizer?.name || "NA").slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {organizer?.name || "Organizer"}
          </p>
          <h1 className="truncate text-xl font-bold sm:text-2xl">{form.event_name || form.title}</h1>
          <p className="mt-0.5 text-sm text-slate-400">{form.title}</p>
          <p className="mt-1 text-xs text-slate-500">
            {participants.length} participant{participants.length === 1 ? "" : "s"}
            {Number(form.registration_fee) > 0 ? ` · Fee NPR ${form.registration_fee}` : " · Free"}
          </p>
        </div>
      </header>

      {participants.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0d111a] px-6 py-14 text-center">
          <ClipboardList className="mx-auto mb-3 h-10 w-10 text-slate-500" />
          <h2 className="text-lg font-semibold">Users are yet to submit</h2>
          <p className="mt-2 text-sm text-slate-400">No published registrations for this form yet.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111a]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-3 font-semibold">SN</th>
                  <th className="px-3 py-3 font-semibold">Profile</th>
                  <th className="px-3 py-3 font-semibold">Player Name</th>
                  <th className="px-3 py-3 font-semibold">In-game Name</th>
                  <th className="px-3 py-3 font-semibold">Game ID</th>
                  {otherKeys.map((k) => (
                    <th key={k} className="px-3 py-3 font-semibold">{k}</th>
                  ))}
                  <th className="px-3 py-3 font-semibold">Payment</th>
                </tr>
              </thead>
              <tbody>
                {participants.map((p, i) => (
                  <tr key={p.id} className="border-b border-white/5 last:border-0">
                    <td className="px-3 py-2.5 tabular-nums text-slate-400">{i + 1}</td>
                    <td className="px-3 py-2.5">
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={p.avatar_url || undefined} alt="" />
                        <AvatarFallback className="text-[10px]">
                          {(p.player_name || "?").slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-white">{p.player_name}</td>
                    <td className="px-3 py-2.5 text-slate-300">{p.in_game_name}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-300">{p.game_id}</td>
                    {otherKeys.map((k) => (
                      <td key={k} className="max-w-[8rem] truncate px-3 py-2.5 text-slate-400">
                        {p.other?.[k] != null ? String(p.other[k]) : "—"}
                      </td>
                    ))}
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold",
                          p.payment_status === "Paid"
                            ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                            : "border-amber-500/30 bg-amber-500/15 text-amber-200",
                        )}
                      >
                        {p.payment_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-[11px] text-slate-600">
        Public list only — private contact and payment proof are hidden.
      </p>
    </div>
  );
}
