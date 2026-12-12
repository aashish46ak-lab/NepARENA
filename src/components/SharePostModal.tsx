import { useEffect, useMemo, useState } from "react";
import { Check, Link2, Loader2, Search, Users, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { createGroupChat, getOrCreateDm, listDmThreads, sendDmMessage } from "@/lib/dm";
import { ilikePattern } from "@/lib/security";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; avatar: string | null; subtitle?: string };

/**
 * Instagram/Facebook-style "Share to" sheet: pick a recent DM contact (or
 * search people), optionally several at once to create a group chat (GC),
 * then send the post link as a message.
 */
export function SharePostModal({
  post,
  onClose,
}: {
  post: { id: string; author_name?: string | null } | null;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<Map<string, Person>>(new Map());
  const [groupName, setGroupName] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!post || !user) return;
    setSelected(new Map());
    setGroupName("");
    setQ("");
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const threads = await listDmThreads(user.id);
        if (cancelled) return;
        const recent: Person[] = threads
          .filter((t) => t.peer_id && t.peer_id !== user.id)
          .slice(0, 8)
          .map((t) => ({
            id: t.peer_id,
            name: t.peer_name,
            avatar: t.peer_avatar,
            subtitle: "Recent chat",
          }));
        setPeople(recent);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [post, user?.id]);

  useEffect(() => {
    const needle = q.trim();
    if (!post || !user || needle.length < 1) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        const { data } = await supabase
          .from("profiles")
          .select("id, username, full_name, avatar_url")
          .ilike("username", ilikePattern(needle))
          .neq("id", user.id)
          .limit(8);
        if (cancelled) return;
        const hits: Person[] = ((data ?? []) as { id: string; username: string | null; full_name: string | null; avatar_url: string | null }[]).map((r) => ({
          id: r.id,
          name: r.full_name?.trim() || r.username || "Player",
          avatar: r.avatar_url ?? null,
          subtitle: r.username ? `@${r.username}` : undefined,
        }));
        setPeople((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const h of hits) byId.set(h.id, h);
          return [...byId.values()];
        });
      })();
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [q, post, user?.id]);

  const toggle = (person: Person) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(person.id)) next.delete(person.id);
      else next.set(person.id, person);
      return next;
    });

  const send = async () => {
    if (!post || !user || !selected.size || busy) return;
    setBusy(true);
    try {
      const url = `${window.location.origin}/posts/${post.id}`;
      const body = `Shared a post${post.author_name ? ` by ${post.author_name}` : ""}:\n${url}`;
      if (selected.size === 1) {
        const [peerId] = [...selected.keys()];
        const cid = await getOrCreateDm(peerId);
        if (!cid) {
          toast.error("Could not open chat");
          return;
        }
        const res = await sendDmMessage({ conversationId: cid, senderId: user.id, body });
        if (res.error) {
          toast.error(res.error);
          return;
        }
      } else {
        const res = await createGroupChat(groupName.trim() || "Post share", [...selected.keys()]);
        if (res.error || !res.id) {
          toast.error(res.error || "Could not create group chat");
          return;
        }
        const sent = await sendDmMessage({ conversationId: res.id, senderId: user.id, body });
        if (sent.error) {
          toast.error(sent.error);
          return;
        }
      }
      toast.success(selected.size > 1 ? "Shared to group" : "Post shared");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!post) return;
    const url = `${window.location.origin}/posts/${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.message(url);
    }
  };

  const visiblePeople = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return people;
    return people.filter((p) => `${p.name} ${p.subtitle ?? ""}`.toLowerCase().includes(needle));
  }, [people, q]);

  if (!post) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border bg-card shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share post"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Share to</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="shrink-0 border-b border-border px-4 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search people…"
              className="min-h-[44px] w-full rounded-full bg-muted py-2 pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => void copyLink()}
          className="flex min-h-[52px] shrink-0 items-center gap-3 border-b border-border px-4 text-left text-sm font-medium transition hover:bg-muted"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted">
            <Link2 className="h-4 w-4" />
          </span>
          Copy link
        </button>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : visiblePeople.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              {q.trim() ? "No people match your search." : "No recent chats yet — search people above."}
            </p>
          ) : (
            visiblePeople.map((person) => {
              const isSel = selected.has(person.id);
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => toggle(person)}
                  aria-pressed={isSel}
                  className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left transition hover:bg-muted"
                >
                  <Avatar className="h-10 w-10 shrink-0">
                    <AvatarImage src={person.avatar ?? undefined} />
                    <AvatarFallback>{person.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{person.name}</span>
                    {person.subtitle ? (
                      <span className="block truncate text-xs text-muted-foreground">{person.subtitle}</span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition",
                      isSel ? "border-sky-500 bg-sky-500 text-white" : "border-muted-foreground/40 text-transparent",
                    )}
                    aria-hidden
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                </button>
              );
            })
          )}
        </div>

        {selected.size > 1 ? (
          <div className="shrink-0 border-t border-border px-4 py-2.5">
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Users className="h-3.5 w-3.5" /> Group name (optional)
            </label>
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="e.g. matchday squad"
              maxLength={40}
              className="min-h-[44px] w-full rounded-full bg-muted px-3.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">Selecting more than one person creates a group chat.</p>
          </div>
        ) : null}

        <div className="shrink-0 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
          <Button
            type="button"
            disabled={!selected.size || busy}
            onClick={() => void send()}
            className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-sky-500 to-violet-600 font-semibold text-white hover:opacity-90"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {selected.size > 1 ? `Create group & send (${selected.size})` : selected.size === 1 ? "Send" : "Select people to share"}
          </Button>
        </div>
      </div>
    </div>
  );
}
