import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { MessageCircle, Send, Loader2, ImagePlus, X, ArrowLeft, Check, CheckCheck, Mic } from "lucide-react";
import { toast } from "sonner";
import { uploadPublicImage } from "@/lib/upload";
import { uploadVoiceFile } from "@/components/VoiceRecorder";
import { cn } from "@/lib/utils";
import { getOrCreateDm, sendDmMessage } from "@/lib/dm";
import { sanitizeUuid } from "@/lib/security";

type Thread = {
  user_id: string;
  sender_name: string | null;
  last_body: string | null;
  last_at: string;
  unread: number;
  avatar_url?: string | null;
};

type Msg = {
  id: string;
  body: string | null;
  image_url: string | null;
  is_from_side: boolean;
  created_at: string;
  sender_name: string | null;
  seen_by_other: boolean;
};

export function MessagesInbox({
  mode: modeProp,
  organizerId,
  onUnreadChange,
}: {
  mode?: "platform" | "organizer";
  organizerId?: string;
  onUnreadChange?: (n: number) => void;
}) {
  const mode: "platform" | "organizer" =
    modeProp ?? (organizerId ? "organizer" : "platform");
  const safeOrganizerId = sanitizeUuid(organizerId ?? "");
  const [kbPad, setKbPad] = useState(0);
  const [threadQ, setThreadQ] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbPad(inset > 40 ? inset : 0);
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    sync();
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);

  const { user, profile } = useAuth();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [threadNotes, setThreadNotes] = useState<Record<string, string>>(() => {
    try {
      const key =
        mode === "organizer" && organizerId
          ? `org-msg-notes:${organizerId}`
          : "platform-msg-notes";
      return JSON.parse(localStorage.getItem(key) || "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });
  const [noteEditId, setNoteEditId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  const saveThreadNote = (uid: string, note: string) => {
    const next = { ...threadNotes };
    if (note.trim()) next[uid] = note.trim().slice(0, 60);
    else delete next[uid];
    setThreadNotes(next);
    try {
      const key =
        mode === "organizer" && organizerId
          ? `org-msg-notes:${organizerId}`
          : "platform-msg-notes";
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* */
    }
    setNoteEditId(null);
    setNoteDraft("");
  };

  const myName =
    profile?.full_name || profile?.username || user?.email?.split("@")[0] || "Admin";

  const loadThreads = async () => {
    setLoading(true);
    try {
      if (mode === "platform") {
        const { data } = await supabase
          .from("platform_messages")
          .select("user_id, body, created_at, is_from_admin, read_by_admin, sender_name")
          .order("created_at", { ascending: false })
          .limit(300);
        const map = new Map<string, Thread>();
        for (const row of data ?? []) {
          const uid = row.user_id as string;
          const bodyStr = String(row.body || "");
          if (bodyStr.startsWith("[org:")) continue;
          if (!map.has(uid)) {
            map.set(uid, {
              user_id: uid,
              sender_name: (row.sender_name as string) || null,
              last_body: bodyStr || null,
              last_at: row.created_at as string,
              unread: 0,
            });
          }
          if (!row.is_from_admin && !row.read_by_admin) {
            map.get(uid)!.unread += 1;
          }
        }
        const ids = [...map.keys()];
        if (ids.length) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, username, full_name, avatar_url")
            .in("id", ids);
          for (const p of profiles ?? []) {
            const t = map.get(p.id as string);
            if (t) {
              t.sender_name =
                t.sender_name ||
                (p.full_name as string) ||
                (p.username as string) ||
                null;
              t.avatar_url = (p.avatar_url as string) || null;
            }
          }
        }
        const list = [...map.values()].sort((a, b) => (a.last_at < b.last_at ? 1 : -1));
        setThreads(list);
        onUnreadChange?.(list.reduce((s, t) => s + t.unread, 0));
      } else if (organizerId) {
        const { data } = await supabase
          .from("organizer_messages")
          .select(
            "user_id, body, created_at, is_from_organizer, read_by_organizer, sender_name",
          )
          .eq("organizer_id", organizerId)
          .order("created_at", { ascending: false })
          .limit(300);
        const map = new Map<string, Thread>();
        for (const row of data ?? []) {
          const uid = row.user_id as string;
          if (!map.has(uid)) {
            map.set(uid, {
              user_id: uid,
              sender_name: (row.sender_name as string) || null,
              last_body: (row.body as string) || null,
              last_at: row.created_at as string,
              unread: 0,
            });
          }
          if (!row.is_from_organizer && !row.read_by_organizer) {
            map.get(uid)!.unread += 1;
          }
        }
        try {
          const { data: plat } = await supabase
            .from("platform_messages")
            .select("user_id, body, created_at, is_from_admin, read_by_admin, sender_name")
            .ilike("body", `[org:${safeOrganizerId}]%`)
            .order("created_at", { ascending: false })
            .limit(200);
          for (const row of plat ?? []) {
            const uid = row.user_id as string;
            if (!map.has(uid)) {
              map.set(uid, {
                user_id: uid,
                sender_name: (row.sender_name as string) || null,
                last_body: String(row.body || "").replace(`[org:${organizerId}] `, ""),
                last_at: row.created_at as string,
                unread: 0,
              });
            }
            if (!row.is_from_admin && !row.read_by_admin) {
              map.get(uid)!.unread += 1;
            }
          }
        } catch {
          /* optional */
        }
        const ids = [...map.keys()];
        if (ids.length) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, username, full_name, avatar_url")
            .in("id", ids);
          for (const p of profiles ?? []) {
            const t = map.get(p.id as string);
            if (t) {
              t.sender_name =
                t.sender_name ||
                (p.full_name as string) ||
                (p.username as string) ||
                null;
              t.avatar_url = (p.avatar_url as string) || null;
            }
          }
        }
        const list = [...map.values()].sort((a, b) => (a.last_at < b.last_at ? 1 : -1));
        setThreads(list);
        onUnreadChange?.(list.reduce((s, t) => s + t.unread, 0));
      }
    } finally {
      setLoading(false);
    }
  };

  const loadMsgs = async (uid: string) => {
    if (mode === "platform") {
      const { data } = await supabase
        .from("platform_messages")
        .select(
          "id, body, image_url, is_from_admin, created_at, sender_name, read_by_user, read_by_admin",
        )
        .eq("user_id", uid)
        .order("created_at", { ascending: true })
        .limit(120);
      setMsgs(
        (
          (data as {
            id: string;
            body: string | null;
            image_url: string | null;
            is_from_admin: boolean;
            created_at: string;
            sender_name: string | null;
            read_by_user: boolean | null;
            read_by_admin: boolean | null;
          }[]) ?? []
        )
          .filter((m) => !String(m.body || "").startsWith("[org:"))
          .map((m) => ({
            id: m.id,
            body: m.body,
            image_url: m.image_url,
            is_from_side: m.is_from_admin,
            created_at: m.created_at,
            sender_name: m.sender_name,
            seen_by_other: m.is_from_admin ? !!m.read_by_user : !!m.read_by_admin,
          })),
      );
      setThreads((prev) => {
        const next = prev.map((t) =>
          t.user_id === uid ? { ...t, unread: 0 } : t,
        );
        onUnreadChange?.(next.reduce((s, t) => s + t.unread, 0));
        return next;
      });
      const rpc = await supabase.rpc("admin_mark_platform_thread_read", {
        p_user_id: uid,
      });
      if (rpc.error) {
        await supabase
          .from("platform_messages")
          .update({ read_by_admin: true })
          .eq("user_id", uid)
          .eq("is_from_admin", false)
          .eq("read_by_admin", false);
      }
    } else if (organizerId) {
      const { data } = await supabase
        .from("organizer_messages")
        .select(
          "id, body, image_url, is_from_organizer, created_at, sender_name, read_by_user, read_by_organizer",
        )
        .eq("organizer_id", organizerId)
        .eq("user_id", uid)
        .order("created_at", { ascending: true })
        .limit(120);
      const fromOrg =
        (
          (data as {
            id: string;
            body: string | null;
            image_url: string | null;
            is_from_organizer: boolean;
            created_at: string;
            sender_name: string | null;
            read_by_user: boolean | null;
            read_by_organizer: boolean | null;
          }[]) ?? []
        ).map((m) => ({
          id: m.id,
          body: m.body,
          image_url: m.image_url,
          is_from_side: m.is_from_organizer,
          created_at: m.created_at,
          sender_name: m.sender_name,
          seen_by_other: m.is_from_organizer
            ? !!m.read_by_user
            : !!m.read_by_organizer,
        }));

      let recovered: Msg[] = [];
      try {
        const { data: plat } = await supabase
          .from("platform_messages")
          .select(
            "id, body, image_url, is_from_admin, created_at, sender_name, read_by_user, read_by_admin",
          )
          .eq("user_id", uid)
          .ilike("body", `[org:${safeOrganizerId}]%`)
          .order("created_at", { ascending: true })
          .limit(120);
        recovered = (
          (plat as {
            id: string;
            body: string | null;
            image_url: string | null;
            is_from_admin: boolean;
            created_at: string;
            sender_name: string | null;
            read_by_user: boolean | null;
            read_by_admin: boolean | null;
          }[]) ?? []
        ).map((m) => ({
          id: m.id,
          body: String(m.body || "").replace(`[org:${organizerId}] `, ""),
          image_url: m.image_url,
          is_from_side: m.is_from_admin,
          created_at: m.created_at,
          sender_name: m.sender_name,
          seen_by_other: m.is_from_admin ? !!m.read_by_user : !!m.read_by_admin,
        }));
      } catch {
        /* */
      }

      const merged = [...fromOrg, ...recovered].sort((a, b) =>
        a.created_at < b.created_at ? -1 : 1,
      );
      setMsgs(merged);

      setThreads((prev) => {
        const next = prev.map((t) =>
          t.user_id === uid ? { ...t, unread: 0 } : t,
        );
        onUnreadChange?.(next.reduce((s, t) => s + t.unread, 0));
        return next;
      });
      await supabase
        .from("organizer_messages")
        .update({ read_by_organizer: true })
        .eq("organizer_id", organizerId)
        .eq("user_id", uid)
        .eq("is_from_organizer", false)
        .eq("read_by_organizer", false);
    }
    void loadThreads();
  };

  useEffect(() => {
    void loadThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, organizerId]);

  useEffect(() => {
    if (active) void loadMsgs(active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Real-time: new/changed messages refresh the thread list + open conversation.
  useEffect(() => {
    const table = mode === "organizer" ? "organizer_messages" : "platform_messages";
    const channel = supabase
      .channel(`inbox-rt-${mode}-${safeOrganizerId || "platform"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          void loadThreads();
          if (active) void loadMsgs(active);
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, safeOrganizerId, active]);

  // Auto-scroll to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, active, kbPad]);

  const send = async () => {
    if (!user || !active) return;
    const body = text.trim();
    if (!body && !photo) return;
    setBusy(true);
    try {
      let image_url: string | null = null;
      let voiceBody: string | null = null;
      if (photo && photo.type.startsWith("audio")) {
        voiceBody = `__voice__:${await uploadVoiceFile(photo, user.id)}`;
      } else if (photo) {
        image_url = await uploadPublicImage(photo, "avatars", { folder: "messages" });
      }
      if (mode === "platform") {
        const payload: Record<string, unknown> = {
          user_id: active,
          body: voiceBody || body || (image_url ? "📷 Photo" : null),
          is_from_admin: true,
          read_by_admin: true,
          read_by_user: false,
          sender_name: myName,
        };
        if (image_url) payload.image_url = image_url;
        const { error } = await supabase.from("platform_messages").insert(payload);
        if (error) throw error;
      } else if (organizerId) {
        const { error } = await supabase.from("organizer_messages").insert({
          organizer_id: organizerId,
          user_id: active,
          body: voiceBody || body || (image_url ? "Photo" : null),
          image_url,
          is_from_organizer: true,
          read_by_organizer: true,
          read_by_user: false,
          sender_name: myName,
        });
        if (error) throw error;
        try {
          const cid = await getOrCreateDm(active);
          if (cid && user) {
            await sendDmMessage({
              conversationId: cid,
              senderId: user.id,
              body: voiceBody || body || undefined,
              imageUrl: image_url || undefined,
            });
          }
        } catch {
          /* non-fatal */
        }
      }
      setText("");
      setPhoto(null);
      void loadMsgs(active);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Send failed");
    } finally {
      setBusy(false);
    }
  };

  const totalUnread = threads.reduce((s, t) => s + t.unread, 0);
  const activeThread = threads.find((t) => t.user_id === active);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Messages</h3>
          {totalUnread > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
              {totalUnread > 99 ? "99+" : totalUnread}
            </span>
          )}
        </div>
        {active && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground md:hidden"
            onClick={() => setActive(null)}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Inbox
          </button>
        )}
      </div>

      <div className="flex items-stretch">
        <div className={cn("w-full shrink-0 md:w-80 md:border-r md:border-border", active ? "hidden md:block" : "block")}>
        <div className="border-b border-border px-3 py-2">
          <input
            value={threadQ}
            onChange={(e) => setThreadQ(e.target.value)}
            placeholder="Search conversations…"
            className="min-h-[44px] w-full rounded-xl border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring"
            aria-label="Search conversations"
          />
        </div>
        <div className="max-h-[480px] overflow-y-auto md:max-h-[560px]">
          {!loading && threads.length > 0 && (
            <div className="flex gap-3 overflow-x-auto border-b border-border px-3 py-3 [-webkit-overflow-scrolling:touch] [scrollbar-width:none]">
              {threads.slice(0, 16).map((th) => (
                <button
                  key={`head-${th.user_id}`}
                  type="button"
                  onClick={() => setActive(th.user_id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setNoteEditId(th.user_id);
                    setNoteDraft(threadNotes[th.user_id] || "");
                  }}
                  className="relative flex w-14 shrink-0 flex-col items-center gap-1"
                >
                  <div className="relative">
                    <div className="grid h-12 w-12 place-items-center overflow-hidden rounded-full bg-muted text-xs font-bold ring-2 ring-border">
                      {th.avatar_url ? (
                        <img src={th.avatar_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        (th.sender_name || "?")[0]?.toUpperCase()
                      )}
                    </div>
                    {th.unread > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-0.5 text-[9px] font-bold text-white">
                        {th.unread > 9 ? "9+" : th.unread}
                      </span>
                    )}
                  </div>
                  <span className="w-full truncate text-center text-[10px] text-muted-foreground">
                    {threadNotes[th.user_id] || th.sender_name || "Member"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {loading && (
            <div className="grid place-items-center py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          )}
          {!loading && threads.length === 0 && (
            <p className="py-12 text-center text-sm text-muted-foreground">No messages yet</p>
          )}
          {threads
            .filter((th) => {
              const needle = threadQ.trim().toLowerCase();
              if (!needle) return true;
              return `${th.sender_name ?? ""} ${th.last_body ?? ""}`.toLowerCase().includes(needle);
            })
            .map((th) => (
            <button
              key={th.user_id}
              type="button"
              onClick={() => setActive(th.user_id)}
              className="flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left hover:bg-muted"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-xs font-bold">
                {th.avatar_url ? (
                  <img src={th.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  (th.sender_name || "?")[0]?.toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">{th.sender_name || "Member"}</p>
                  {th.unread > 0 && (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                      {th.unread}
                    </span>
                  )}
                </div>
                {threadNotes[th.user_id] && (
                  <p className="truncate text-[10px] text-sky-600 dark:text-sky-400/80">{threadNotes[th.user_id]}</p>
                )}
                <p className="truncate text-xs text-muted-foreground">{th.last_body}</p>
              </div>
            </button>
          ))}
        </div>
        </div>
        <div className={cn("min-w-0 flex-1", !active && "hidden md:block")}>
        {!active ? (
          <div className="hidden h-[560px] flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground md:flex">
            <MessageCircle className="h-8 w-8" />
            <p className="text-sm font-medium text-foreground">Select a conversation</p>
            <p className="text-xs">Pick a thread on the left to read and reply.</p>
          </div>
        ) : (
        <div className="flex h-[420px] flex-col md:h-[560px]">
          <div className="border-b border-border px-4 py-2 text-sm font-medium">
            {activeThread?.sender_name || "Conversation"}
            {active && (
              <button
                type="button"
                className="ml-2 text-[10px] font-normal text-sky-600 dark:text-sky-400 hover:underline"
                onClick={() => {
                  setNoteEditId(active);
                  setNoteDraft(threadNotes[active] || "");
                }}
              >
                Note
              </button>
            )}
          </div>
          <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto p-3">
            {msgs.map((m, idx) => {
              const day = new Date(m.created_at).toDateString();
              const prevDay = idx > 0 ? new Date(msgs[idx - 1]!.created_at).toDateString() : null;
              return (
              <div key={m.id} className="contents">
                {day !== prevDay ? (
                  <div className="flex justify-center py-1">
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {new Date(m.created_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                    </span>
                  </div>
                ) : null}
              <div
                key={m.id}
                className={cn("flex", m.is_from_side ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                    m.is_from_side
                      ? "bg-sky-600/90 text-white"
                      : "bg-muted text-foreground",
                  )}
                >
                  {m.image_url && (
                    <button type="button" className="mb-1 block" onClick={() => setLightbox(m.image_url)}>
                      <img
                        src={m.image_url}
                        alt=""
                        className="max-h-40 rounded-lg object-cover"
                      />
                    </button>
                  )}
                  {m.body?.startsWith("__voice__:") ? (
                    <audio controls preload="metadata" src={m.body.slice("__voice__:".length)} className="w-[200px] max-w-full" aria-label="Voice message" />
                  ) : m.body ? (
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  ) : null}
                  <div
                    className={cn(
                      "mt-1 flex items-center gap-1 text-[10px]",
                      m.is_from_side ? "justify-end text-foreground/70" : "text-muted-foreground",
                    )}
                  >
                    <span>
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {m.is_from_side &&
                      (m.seen_by_other ? (
                        <span className="inline-flex items-center gap-0.5 text-sky-200" title="Seen">
                          <CheckCheck className="h-3 w-3" /> Seen
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5" title="Delivered">
                          <Check className="h-3 w-3" /> Delivered
                        </span>
                      ))}
                  </div>
                </div>
              </div>
              </div>
              );
            })}
          </div>
          <div
            className="sticky bottom-0 border-t border-border bg-card/p-2"
            style={{ paddingBottom: kbPad ? kbPad + 8 : undefined }}
          >
            {photo && (
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate">{photo.name}</span>
                <button type="button" onClick={() => setPhoto(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="cursor-pointer rounded-lg border border-border p-2 hover:bg-muted">
                <ImagePlus className="h-4 w-4" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
                />
              </label>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Message…"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                title="Voice message"
                onClick={() => {
                  void (async () => {
                    try {
                      if (!navigator.mediaDevices?.getUserMedia) {
                        toast.error("Voice not supported on this device");
                        return;
                      }
                      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                      const rec = new MediaRecorder(stream);
                      const chunks: BlobPart[] = [];
                      rec.ondataavailable = (e) => {
                        if (e.data.size) chunks.push(e.data);
                      };
                      rec.onstop = () => {
                        stream.getTracks().forEach((tr) => tr.stop());
                        const blob = new Blob(chunks, { type: "audio/webm" });
                        const file = new File([blob], `voice-${Date.now()}.webm`, {
                          type: "audio/webm",
                        });
                        setPhoto(file as unknown as File);
                        setText((prev) => prev || "Voice message");
                        toast.message("Voice attached — tap send");
                      };
                      rec.start();
                      toast.message("Recording 8s…");
                      window.setTimeout(() => {
                        if (rec.state === "recording") rec.stop();
                      }, 8000);
                    } catch {
                      toast.error("Microphone permission denied");
                    }
                  })();
                }}
              >
                <Mic className="h-4 w-4" />
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void send()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
        )}
        </div>
      </div>

      {noteEditId && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setNoteEditId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-foreground">Chat note</h3>
            <p className="mt-1 text-[11px] text-muted-foreground">Shown under chat head (private, this device)</p>
            <input
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={60}
              placeholder="e.g. Top player / pending refund"
              className="mt-3 w-full rounded-xl border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none focus:border-sky-500/40"
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setNoteEditId(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-sky-500 text-white"
                onClick={() => saveThreadNote(noteEditId, noteDraft)}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightbox(null)}
          role="dialog"
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-muted p-2 text-foreground"
            onClick={() => setLightbox(null)}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightbox}
            alt="Full size"
            className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
