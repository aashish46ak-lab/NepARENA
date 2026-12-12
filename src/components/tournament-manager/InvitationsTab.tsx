import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Profile, type Tournament } from "@/lib/supabase";
import { logActivity } from "@/lib/activity";
import { listForms, listRegistrations, type Registration } from "@/lib/forms";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, UserPlus, ClipboardList, Filter, CheckCircle2, Clock } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { TournamentData } from "./shared";
import { handleError, safeOrFilter } from "@/lib/security";

type PaymentFilter = "all" | "paid" | "unpaid";

function nameFromReg(r: Registration): string {
  const data = r.submission_data || {};
  for (const [k, v] of Object.entries(data)) {
    if (/name|player|ign/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  for (const v of Object.values(data)) {
    if (typeof v === "string" && v.trim().length > 1) return v.trim();
  }
  return r.profile?.full_name || r.profile?.username || r.user_email || "Player";
}

function paymentStatusLabel(row: Registration): "Paid" | "Unpaid" | "Pending" {
  const ps = row.payment_status?.toLowerCase();
  if (ps === "paid") return "Paid";
  if (ps === "pending") return "Pending";
  return "Unpaid";
}

function paymentStatusBadge(status: ReturnType<typeof paymentStatusLabel>) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] px-2 py-0.5",
        status === "Paid" && "border-emerald-500/40 text-emerald-600 dark:text-emerald-300 bg-emerald-500/10",
        status === "Pending" && "border-amber-500/40 text-amber-600 dark:text-amber-300 bg-amber-500/10",
        status === "Unpaid" && "border-slate-500/40 text-muted-foreground bg-slate-500/10"
      )}
    >
      {status === "Paid" ? (
        <>
          <CheckCircle2 className="mr-1 h-2.5 w-2.5" /> Paid
        </>
      ) : status === "Pending" ? (
        <>
          <Clock className="mr-1 h-2.5 w-2.5" /> Pending
        </>
      ) : (
        "Unpaid"
      )}
    </Badge>
  );
}

export function InvitationsTab({ tournament, data }: { tournament: Tournament; data: TournamentData }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);

  const [formId, setFormId] = useState("");
  const [formSelected, setFormSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [payFilter, setPayFilter] = useState<PaymentFilter>("all");
  const [bulkImporting, setBulkImporting] = useState<"paid" | "unpaid" | null>(null);

  const organizerId = tournament.organizer_id || null;
  const participantIds = new Set(data.players.map((p) => p.user_id).filter(Boolean));
  const participantEmails = new Set(
    data.players.map((p) => (p as { email?: string | null }).email?.toLowerCase()).filter(Boolean) as string[],
  );
  const participantNames = new Set(data.players.map((p) => (p.player_name || "").toLowerCase()).filter(Boolean));

  const formsQ = useQuery({
    queryKey: ["tm_forms", organizerId],
    enabled: !!organizerId,
    queryFn: () => listForms(organizerId!, false),
  });

  const regsQ = useQuery({
    queryKey: ["tm_form_regs", formId],
    enabled: !!formId,
    queryFn: () => listRegistrations([formId]),
  });

  const allFormRows = useMemo(() => {
    const rows = regsQ.data ?? [];
    return rows.filter((r) => {
      if (r.user_id && participantIds.has(r.user_id)) return false;
      if (r.user_email && participantEmails.has(r.user_email.toLowerCase())) return false;
      const n = nameFromReg(r).toLowerCase();
      if (n && participantNames.has(n)) return false;
      return true;
    });
  }, [regsQ.data, participantIds, participantEmails, participantNames]);

  const formRows = useMemo(() => {
    if (payFilter === "all") return allFormRows;
    return allFormRows.filter((r) => paymentStatusLabel(r).toLowerCase() === payFilter);
  }, [allFormRows, payFilter]);

  const paidCount = allFormRows.filter((r) => paymentStatusLabel(r) === "Paid").length;
  const unpaidCount = allFormRows.filter((r) => paymentStatusLabel(r) !== "Paid").length;

  const search = async (needle: string) => {
    setQ(needle);
    if (!needle.trim()) return setResults([]);
    setSearching(true);
    const { data: rows } = await supabase
      .from("profiles")
      .select("*")
      .or(safeOrFilter({ username: needle, full_name: needle, favourite_club: needle }))
      .eq("is_suspended", false)
      .limit(10);
    setResults(((rows ?? []) as Profile[]).filter((p) => !participantIds.has(p.id)));
    setSearching(false);
  };

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addSelected = async () => {
    if (selected.size === 0) return;
    setAdding(true);
    const chosen = results.filter((r) => selected.has(r.id));
    const payload = chosen.map((p) => ({
      tournament_id: tournament.id,
      user_id: p.id,
      player_name: p.full_name || p.username || "Player",
      club: p.favourite_club,
      photo_url: p.avatar_url,
      status: "approved" as const,
    }));
    const { error } = await supabase.from("tournament_participants").insert(payload);
    setAdding(false);
    if (error)
      return toast.error(
        error.message.includes("duplicate") ? "One or more are already participants" : handleError(error, "InvitationsTab.addSelected"),
      );
    toast.success(`${payload.length} player${payload.length > 1 ? "s" : ""} added`);
    void logActivity("players.add_direct", { tournament: tournament.name, count: payload.length });
    setSelected(new Set());
    setResults([]);
    setQ("");
    data.reload();
  };

  const addOne = async (p: Profile) => {
    const { error } = await supabase.from("tournament_participants").insert({
      tournament_id: tournament.id,
      user_id: p.id,
      player_name: p.full_name || p.username || "Player",
      club: p.favourite_club,
      photo_url: p.avatar_url,
      status: "approved",
    });
    if (error) return toast.error(error.message.includes("duplicate") ? "Already a participant" : handleError(error, "InvitationsTab.addOne"));
    toast.success(`${p.full_name || p.username} added`);
    void logActivity("players.add_direct", { tournament: tournament.name, count: 1 });
    setResults((r) => r.filter((x) => x.id !== p.id));
    setSelected((s) => {
      const next = new Set(s);
      next.delete(p.id);
      return next;
    });
    data.reload();
  };

  const toggleFormRow = (id: string) => {
    setFormSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const importFromForm = async () => {
    if (!formSelected.size) return;
    setImporting(true);
    const chosen = formRows.filter((r) => formSelected.has(r.id));
    const payload = chosen.map((r) => ({
      tournament_id: tournament.id,
      user_id: r.user_id || null,
      player_name: nameFromReg(r),
      club: null as string | null,
      photo_url: r.profile?.avatar_url || null,
      status: "approved" as const,
    }));
    const { error } = await supabase.from("tournament_participants").insert(payload);
    setImporting(false);
    if (error)
      return toast.error(
        error.message.includes("duplicate") ? "Some players already in tournament" : handleError(error, "InvitationsTab.importFromForm"),
      );
    toast.success(`Imported ${payload.length} from form`);
    void logActivity("players.import_form", { tournament: tournament.name, count: payload.length, formId });
    setFormSelected(new Set());
    data.reload();
  };

  const bulkImportByPayment = async (type: "paid" | "unpaid") => {
    const targetRows = allFormRows.filter((r) => paymentStatusLabel(r).toLowerCase() === type);
    if (targetRows.length === 0) {
      toast.message(`No ${type} players to import`);
      return;
    }
    setBulkImporting(type);
    const payload = targetRows.map((r) => ({
      tournament_id: tournament.id,
      user_id: r.user_id || null,
      player_name: nameFromReg(r),
      club: null as string | null,
      photo_url: r.profile?.avatar_url || null,
      status: "approved" as const,
    }));
    const { error } = await supabase.from("tournament_participants").insert(payload);
    setBulkImporting(null);
    if (error)
      return toast.error(
        error.message.includes("duplicate") ? `Some ${type} players already in tournament` : handleError(error, "InvitationsTab.bulkImportByPayment"),
      );
    toast.success(`Imported ${payload.length} ${type} player${payload.length > 1 ? "s" : ""} from form`);
    void logActivity("players.bulk_import_form", { tournament: tournament.name, count: payload.length, formId, type });
    setFormSelected(new Set());
    data.reload();
  };

  return (
    <div className="space-y-5 pt-4">
      <div className="glass space-y-3 rounded-2xl p-5">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          <ClipboardList className="h-4 w-4" /> Import players from registration form
        </h3>
        <p className="text-xs text-muted-foreground">
          Pick an existing form, filter by payment status, and add players to this tournament as approved.
        </p>
        {!organizerId ? (
          <p className="text-xs text-amber-600 dark:text-amber-400">Tournament has no organizer linked — cannot load forms.</p>
        ) : formsQ.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <select
              className="w-full max-w-md rounded-xl border border-border bg-background px-3 py-2 text-sm"
              value={formId}
              onChange={(e) => {
                setFormId(e.target.value);
                setFormSelected(new Set());
              }}
            >
              <option value="">Select a form…</option>
              {(formsQ.data ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} ({f.status}) · {f.registration_count ?? 0} entries
                </option>
              ))}
            </select>
            {formId && regsQ.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {formId && !regsQ.isPending && allFormRows.length === 0 && (
              <p className="text-xs text-muted-foreground">No new submissions to import (or already added).</p>
            )}
            {formRows.length > 0 && (
              <>
                {/* Payment Filter Tabs */}
                <div className="flex gap-1 rounded-lg bg-background p-1">
                  {(["all", "paid", "unpaid"] as PaymentFilter[]).map((filter) => {
                    const count = filter === "all" ? allFormRows.length : filter === "paid" ? paidCount : unpaidCount;
                    return (
                      <Button
                        key={filter}
                        variant={payFilter === filter ? "default" : "ghost"}
                        size="sm"
                        className="h-7 px-2 text-xs gap-1"
                        onClick={() => {
                          setPayFilter(filter);
                          setFormSelected(new Set());
                        }}
                      >
                        <Filter className="h-3 w-3" />
                        {filter.charAt(0).toUpperCase() + filter.slice(1)}
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px]">{count}</span>
                      </Button>
                    );
                  })}
                </div>

                {/* Bulk Import Actions */}
                <div className="flex flex-wrap gap-2">
                  {paidCount > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/10"
                      disabled={bulkImporting !== null}
                      onClick={() => void bulkImportByPayment("paid")}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Import All Paid ({paidCount})
                    </Button>
                  )}
                  {unpaidCount > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 border-amber-500/40 text-amber-600 dark:text-amber-300 hover:bg-amber-500/10"
                      disabled={bulkImporting !== null}
                      onClick={() => void bulkImportByPayment("unpaid")}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Import All Unpaid ({unpaidCount})
                    </Button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox
                      checked={formSelected.size === formRows.length}
                      onCheckedChange={(v) =>
                        setFormSelected(v ? new Set(formRows.map((r) => r.id)) : new Set())
                      }
                    />
                    Select all ({formRows.length})
                  </div>
                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {formRows.map((r) => {
                      const payStatus = paymentStatusLabel(r);
                      return (
                        <div key={r.id} className="flex items-center gap-3 rounded-xl border border-border/60 p-2.5">
                          <Checkbox
                            checked={formSelected.has(r.id)}
                            onCheckedChange={() => toggleFormRow(r.id)}
                          />
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={r.profile?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-[10px]">
                              {nameFromReg(r).slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{nameFromReg(r)}</div>
                            <div className="truncate text-xs text-muted-foreground">{r.user_email}</div>
                          </div>
                          {paymentStatusBadge(payStatus)}
                        </div>
                      );
                    })}
                  </div>
                  <Button
                    onClick={() => void importFromForm()}
                    disabled={importing || formSelected.size === 0}
                    className="btn-primary-high-contrast"
                  >
                    {importing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <UserPlus className="mr-1.5 h-4 w-4" />
                        Import {formSelected.size || ""} selected
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      <div className="glass space-y-3 rounded-2xl p-5">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          <UserPlus className="h-4 w-4" /> Add registered players directly
        </h3>
        <p className="text-xs text-muted-foreground">
          Search and add — players are added straight into the tournament as approved. No invitation link is sent.
        </p>
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => void search(e.target.value)}
            placeholder="Search by username, name or club"
            className="pl-9"
          />
        </div>
        {searching && <Loader2 className="h-4 w-4 animate-spin" />}
        {results.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={selected.size === results.length && results.length > 0}
                onCheckedChange={(v) => setSelected(v ? new Set(results.map((r) => r.id)) : new Set())}
              />
              Select all ({results.length})
            </div>
            {results.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-xl border border-border/60 p-2.5">
                <Checkbox checked={selected.has(m.id)} onCheckedChange={() => toggle(m.id)} />
                <Avatar className="h-8 w-8">
                  <AvatarImage src={m.avatar_url ?? undefined} />
                  <AvatarFallback className="bg-gradient-brand text-[10px] text-primary-foreground">
                    {(m.favourite_club || m.full_name || m.username || "P").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.full_name ?? m.username}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {m.username ? `@${m.username}` : ""} {m.favourite_club ? `· ${m.favourite_club}` : ""}
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void addOne(m)}>
                  <UserPlus className="mr-1 h-3.5 w-3.5" /> Add
                </Button>
              </div>
            ))}
            <Button
              onClick={() => void addSelected()}
              disabled={adding || selected.size === 0}
              className="btn-primary-high-contrast"
            >
              {adding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <UserPlus className="mr-1.5 h-4 w-4" /> Add {selected.size || ""} selected player
                  {selected.size === 1 ? "" : "s"}
                </>
              )}
            </Button>
          </div>
        )}
        {q && !searching && results.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No matching members, or they&apos;re already in this tournament.
          </p>
        )}
      </div>
    </div>
  );
}
