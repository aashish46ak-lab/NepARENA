import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { useAuth } from "@/hooks/useAuth";
import { buildSeoHead } from "@/lib/seo";
import {
  formatMsgTime,
  getOrCreateDm,
  listDmMessages,
  listDmThreads,
  markDmRead,
  reactToDm,
  sendDmMessage,
  getMyNote,
  setMyNote,
  deleteMyNote,
  listFriendNotes,
  listGroupMembers,
  getPeerLastRead,
  type UserNote,
  type GroupMember,
  type DmMessage,
  type DmThread,
} from "@/lib/dm";
import { listActiveOrganizers, type Organizer } from "@/lib/organizers";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellOff,
  Building2,
  ChevronDown,
  ImagePlus,
  Info,
  Pencil,
  Phone,
  Smile,
  Video,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { uploadPublicImage } from "@/lib/upload";
import { VoiceRecorderButton, uploadVoiceFile } from "@/components/VoiceRecorder";
import { notify } from "@/lib/notifications";
import { setChatOpen } from "@/lib/chat-nav";
import { useQuery } from "@tanstack/react-query";
import { safeOrFilter } from "@/lib/security";

export const Route = createFileRoute("/messages")({
  validateSearch: (s: Record<string, unknown>): { with?: string; c?: string } => ({
    with: typeof s.with === "string" ? s.with : undefined,
    c: typeof s.c === "string" ? s.c : undefined,
  }),
  head: () => ({
    ...buildSeoHead({
      title: "Messages — NepARENA",
      description: "Direct messages on NepARENA",
      path: "/messages",
    }),
  }),
  component: MessagesPage,
});

type ComposeHit = {
  kind: "user" | "organizer";
  id: string;
  name: string;
  subtitle: string;
  avatar: string | null;
  peerId: string;
  verified?: boolean;
};

const CHAT_THEMES = [
  { id: "default", label: "Default", cls: "from-sky-500 to-violet-600" },
  { id: "ocean", label: "Ocean", cls: "from-sky-500 to-emerald-500" },
  { id: "sunset", label: "Sunset", cls: "from-orange-500 to-rose-500" },
  { id: "grape", label: "Grape", cls: "from-violet-500 to-fuchsia-600" },
  { id: "berry", label: "Berry", cls: "from-pink-500 to-rose-600" },
  { id: "slate", label: "Slate", cls: "from-slate-500 to-slate-700" },
] as const;

const QUICK_REACTIONS = ["❤️", "🔥", "😂", "👍", "😮", "🎉"] as const;

/** Rich preview card when a shared post link is sent in chat (not just the URL). */
function SharedPostCard({ postId, title }: { postId: string; title?: string }) {
  const { data } = useQuery({
    queryKey: ["shared_post", postId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: post } = await supabase
        .from("posts")
        .select("id, body, image_url, author_id")
        .eq("id", postId)
        .maybeSingle();
      if (!post) return null;
      const { data: prof } = await supabase
        .from("profiles")
        .select("full_name, username, avatar_url")
        .eq("id", (post as { author_id: string }).author_id)
        .maybeSingle();
      return {
        ...(post as { id: string; body: string | null; image_url: string | null }),
        authorName:
          (prof as { full_name?: string | null; username?: string | null } | null)?.full_name?.trim() ||
          (prof as { username?: string | null } | null)?.username ||
          "Player",
        authorAvatar: (prof as { avatar_url?: string | null } | null)?.avatar_url ?? null,
      };
    },
  });
  if (!data) return <p className="whitespace-pre-wrap break-words">{title}</p>;
  return (
    <a
      href={`/posts/${postId}`}
      className="block w-[230px] overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm"
    >
      {data.image_url ? <img src={data.image_url} alt="" className="h-28 w-full object-cover" loading="lazy" /> : null}
      <div className="p-2.5">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <Avatar className="h-5 w-5 shrink-0">
            <AvatarImage src={data.authorAvatar ?? undefined} />
            <AvatarFallback className="text-[8px]">{data.authorName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <span className="truncate">{data.authorName}</span>
        </p>
        <p className="mt-1 line-clamp-3 text-xs leading-snug text-muted-foreground">{data.body || "Shared a post"}</p>
        <span className="mt-1.5 block text-[11px] font-semibold text-sky-600 dark:text-sky-400">View post →</span>
      </div>
    </a>
  );
}

function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) return "";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return formatMsgTime(iso);
}

function MessagesPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate({ from: "/messages" });
  const search = Route.useSearch();
  const [threads, setThreads] = useState<DmThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mobileChat, setMobileChat] = useState(false);
  const [kbInset, setKbInset] = useState(0);
  const [myNote, setMyNoteState] = useState<UserNote | null>(null);
  const [friendNotes, setFriendNotes] = useState<UserNote[]>([]);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [peerTyping, setPeerTyping] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [peerLastRead, setPeerLastRead] = useState<string | null>(null);
  const [myLastReadAt, setMyLastReadAt] = useState<string | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [muted, setMuted] = useState(false);
  const [chatThemeId, setChatThemeId] = useState<string>("default");
  const [quickReact, setQuickReact] = useState<string>("❤️");
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  const [editingNickFor, setEditingNickFor] = useState<string | null>(null);
  const [nickDraft, setNickDraft] = useState("");
  const [chatSearch, setChatSearch] = useState("");
  const [peerNicknames, setPeerNicknames] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("neparena-nicknames") || "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });
  const [peerNickDraft, setPeerNickDraft] = useState("");
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef(0);
  const nearBottomRef = useRef(true);
  const [tab, setTab] = useState<"inbox" | "requests">("inbox");
  const [query, setQuery] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeQ, setComposeQ] = useState("");
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeResults, setComposeResults] = useState<ComposeHit[]>([]);
  const [followedOrgs, setFollowedOrgs] = useState<Organizer[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const body = document.body;
    const html = document.documentElement;
    const y = window.scrollY || 0;
    const prev = { o: body.style.overflow, p: body.style.position, t: body.style.top, w: body.style.width, ho: html.style.overflow };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    return () => {
      body.style.overflow = prev.o;
      body.style.position = prev.p;
      body.style.top = prev.t;
      body.style.width = prev.w;
      html.style.overflow = prev.ho;
      body.removeAttribute("data-mobile-chat");
      window.scrollTo(0, y);
    };
  }, []);

  useEffect(() => {
    if (mobileChat) document.body.setAttribute("data-mobile-chat", "1");
    else document.body.removeAttribute("data-mobile-chat");
  }, [mobileChat]);

  useEffect(() => {
    if (!mobileChat) { setKbInset(0); return; }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 40 ? inset : 0);
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end" }));
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [mobileChat]);

  const inbox = useMemo(() => threads.filter((t) => t.status === "active"), [threads]);
  const requests = useMemo(() => threads.filter((t) => t.status === "request"), [threads]);
  const filteredList = useMemo(() => {
    const base = tab === "requests" ? requests : inbox;
    if (!query.trim()) return base;
    const q = query.toLowerCase();
    return base.filter((t) => t.peer_name.toLowerCase().includes(q));
  }, [tab, requests, inbox, query]);
  const activeThread = useMemo(() => threads.find((t) => t.conversation_id === activeId) ?? null, [threads, activeId]);

  const reloadThreads = async () => {
    if (!user) return;
    setThreads(await listDmThreads(user.id));
  };

  useEffect(() => {
    if (!user) return;
    void (async () => {
      setLoading(true);
      await reloadThreads();
      setLoading(false);
    })();
  }, [user?.id]);

  useEffect(() => {
    if (search.c) { setActiveId(search.c); setMobileChat(window.innerWidth < 768); }
  }, [search.c]);

  useEffect(() => {
    if (!user || !search.with || search.c) return;
    let cancelled = false;
    void (async () => {
      const cid = await getOrCreateDm(search.with!);
      if (cancelled || !cid) return;
      setActiveId(cid);
      setMobileChat(window.innerWidth < 768);
      void navigate({ search: { c: cid, with: search.with } });
      await reloadThreads();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, search.with]);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        const orgs = await listActiveOrganizers();
        const { data: follows } = await supabase.from("organizer_followers").select("organizer_id").eq("user_id", user.id);
        const ids = new Set((follows ?? []).map((r: { organizer_id: string }) => r.organizer_id));
        const mine = orgs.filter((o) => ids.has(o.id) && (o as { owner_user_id?: string }).owner_user_id && (o as { owner_user_id?: string }).owner_user_id !== user.id);
        setFollowedOrgs(mine.length ? mine : orgs.filter((o) => (o as { owner_user_id?: string }).owner_user_id && (o as { owner_user_id?: string }).owner_user_id !== user.id).slice(0, 12));
      } catch { /* ignore */ }
    })();
  }, [user?.id]);

  useEffect(() => {
    if (!composeOpen || !user) return;
    const q = composeQ.trim();
    const t = window.setTimeout(() => {
      void (async () => {
        const out: ComposeHit[] = [];
        try {
          const orgs = await listActiveOrganizers();
          const ql = q.toLowerCase();
          const matched = (q
            ? orgs.filter((o) => o.name.toLowerCase().includes(ql) || o.slug.toLowerCase().includes(ql))
            : followedOrgs.length ? followedOrgs : orgs.slice(0, 8)
          ).filter((o) => (o as { owner_user_id?: string }).owner_user_id && (o as { owner_user_id?: string }).owner_user_id !== user.id);
          for (const o of matched.slice(0, 10)) {
            out.push({
              kind: "organizer",
              id: o.id,
              name: o.name,
              subtitle: o.is_verified ? "Verified organizer" : "Organizer",
              avatar: o.logo_url,
              peerId: (o as { owner_user_id: string }).owner_user_id,
              verified: o.is_verified,
            });
          }
        } catch { /* ignore */ }
        if (q.length >= 1) {
          const { data: people } = await supabase
            .from("profiles")
            .select("id, username, full_name, avatar_url, is_verified")
            .or(safeOrFilter({ username: q, full_name: q }))
            .neq("id", user.id)
            .limit(12);
          for (const p of people ?? []) {
            const name = (p.full_name as string)?.trim() || (p.username as string)?.trim() || "Player";
            if (out.some((r) => r.peerId === p.id && r.kind === "organizer")) continue;
            out.push({
              kind: "user",
              id: p.id as string,
              name,
              subtitle: (p.username as string) ? `@${p.username}` : "Player",
              avatar: (p.avatar_url as string) ?? null,
              peerId: p.id as string,
              verified: !!(p as { is_verified?: boolean }).is_verified,
            });
          }
        }
        setComposeResults(out);
      })();
    }, 220);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeOpen, composeQ, user?.id, followedOrgs]);

  // Bottom navbar hides only while a specific conversation is open.
  useEffect(() => {
    setChatOpen(mobileChat);
  }, [mobileChat]);
  useEffect(() => () => setChatOpen(false), []);

  useEffect(() => {
    if (activeThread) setPeerNickDraft(peerNicknames[activeThread.peer_id] ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  useEffect(() => {
    if (!user || !activeId) return;
    void (async () => {
      // Capture MY read position BEFORE marking read — drives the
      // "New messages" divider for messages that arrived while away.
      const { data: mem } = await supabase
        .from("dm_members")
        .select("last_read_at")
        .eq("conversation_id", activeId)
        .eq("user_id", user.id)
        .maybeSingle();
      setMyLastReadAt((mem as { last_read_at?: string | null } | null)?.last_read_at ?? null);
      setMessages(await listDmMessages(activeId));
      await markDmRead(activeId, user.id);
      await reloadThreads();
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    })();
  }, [user?.id, activeId]);

  // Seen-by + group member names for the open thread.
  useEffect(() => {
    if (!user || !activeId) return;
    let cancelled = false;
    void (async () => {
      try {
        const thread = threads.find((t) => t.conversation_id === activeId);
        if (thread?.is_group) {
          const members = await listGroupMembers(activeId);
          if (!cancelled) setGroupMembers(members);
        } else {
          setGroupMembers([]);
        }
        const peerRead = await getPeerLastRead(activeId, user.id);
        if (!cancelled) setPeerLastRead(peerRead);
      } catch {
        /* non-fatal */
      }
    })();
    try {
      setMuted(localStorage.getItem(`dm-muted:${activeId}`) === "1");
      const theme = localStorage.getItem(`dm-theme:${activeId}`);
      setChatThemeId(theme && CHAT_THEMES.some((t) => t.id === theme) ? theme : "default");
      setQuickReact(localStorage.getItem(`dm-quickreact:${activeId}`) || "❤️");
      const nicksRaw = localStorage.getItem(`dm-nicks:${activeId}`);
      setNicknames(nicksRaw ? (JSON.parse(nicksRaw) as Record<string, string>) : {});
    } catch {
      setMuted(false);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, user?.id]);

  // Real-time DM updates: incoming messages appear without a manual refresh.
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`dm-rt-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dm_messages" },
        () => {
          void (async () => {
            if (activeId) {
              setMessages(await listDmMessages(activeId));
              // Only yank to bottom when the reader is already near the end —
              // reading history shouldn't jump when a new message arrives.
              if (nearBottomRef.current) {
                setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
              }
            }
            await reloadThreads();
          })();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dm_members" },
        () => {
          if (!activeId) return;
          void (async () => {
            try {
              setPeerLastRead(await getPeerLastRead(activeId, user.id));
              const thread = threads.find((t) => t.conversation_id === activeId);
              if (thread?.is_group) setGroupMembers(await listGroupMembers(activeId));
            } catch {
              /* non-fatal */
            }
          })();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, activeId]);

  // Typing indicator over an ephemeral broadcast channel (no DB writes).
  useEffect(() => {
    if (!user || !activeId) return;
    const ch = supabase.channel(`dm-typing-${activeId}`);
    typingChannelRef.current = ch;
    const sub = ch
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const p = payload as { user_id?: string; typing?: boolean } | null;
        if (p?.user_id && p.user_id !== user.id) {
          setPeerTyping(!!p.typing);
          if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
          if (p.typing) {
            typingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 3000);
          }
        }
      })
      .subscribe();
    void sub;
    return () => {
      void supabase.removeChannel(ch);
      if (typingChannelRef.current === ch) typingChannelRef.current = null;
      setPeerTyping(false);
    };
  }, [activeId, user?.id]);

  useEffect(() => {
    const ch = typingChannelRef.current;
    if (!ch || !user || !activeId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 1500) return;
    lastTypingSentRef.current = now;
    void ch.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: user.id, typing: text.trim().length > 0 },
    });
  }, [text, activeId, user?.id]);

  // IG-style notes: my current note + friends' active notes (24h expiry).
  useEffect(() => {
    if (!user) return;
    void getMyNote(user.id).then(setMyNoteState).catch(() => undefined);
  }, [user?.id]);

  useEffect(() => {
    if (!user || !threads.length) return;
    const peerIds = [...new Set(threads.map((t) => t.peer_id).filter((id) => id && id !== user.id))];
    if (!peerIds.length) return;
    let cancelled = false;
    void listFriendNotes(peerIds)
      .then((notes) => {
        if (!cancelled) setFriendNotes(notes);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [threads, user?.id]);

  // Presence: who's online right now (green dot + "Active now").
  useEffect(() => {
    if (!user) return;
    const ch = supabase.channel("neparena-presence-global");
    const sub = ch
      .on("presence", { event: "sync" }, () => {
        const state = ch.presenceState<{ user_id?: string }>();
        const ids = new Set<string>();
        for (const key of Object.keys(state)) {
          for (const p of state[key] ?? []) {
            if (p?.user_id) ids.add(p.user_id);
          }
        }
        setOnlineIds(ids);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await ch.track({ user_id: user.id, at: Date.now() });
        }
      });
    void sub;
    return () => {
      void supabase.removeChannel(ch);
      setOnlineIds(new Set());
    };
  }, [user?.id]);

  const openThreadByPeer = (peerId: string) => {
    const existing = threads.find((t) => t.peer_id === peerId);
    if (existing) {
      openThread(existing.conversation_id);
    } else {
      void startChatWithPeer(peerId);
    }
  };

  const startChatWithPeer = async (peerId: string, label?: string) => {
    if (!user || composeBusy || !peerId || peerId === user.id) return;
    setComposeBusy(true);
    try {
      const cid = await getOrCreateDm(peerId);
      if (!cid) { toast.error("Could not start chat"); return; }
      setComposeOpen(false);
      setComposeQ("");
      setActiveId(cid);
      setMobileChat(window.innerWidth < 768);
      void navigate({ search: { c: cid, with: peerId } });
      await reloadThreads();
      if (label) toast.message(`Chat with ${label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start chat");
    } finally {
      setComposeBusy(false);
    }
  };

  const openThread = (id: string) => {
    setActiveId(id);
    setMobileChat(window.innerWidth < 768);
    void navigate({ search: { c: id } });
  };

  const closeChat = () => {
    setMobileChat(false);
    setActiveId(null);
    void navigate({ search: {} });
  };

  const send = async () => {
    if (!user || !activeId || !text.trim() || busy) return;
    setBusy(true);
    const body = text.trim();
    setText("");
    // Optimistic: show the message instantly, replace with server rows on refetch.
    const tempId = `temp-${Date.now()}`;
    nearBottomRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        conversation_id: activeId,
        sender_id: user.id,
        body,
        image_url: null,
        reaction: null,
        created_at: new Date().toISOString(),
      },
    ]);
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 30);
    const res = await sendDmMessage({ conversationId: activeId, senderId: user.id, body });
    setBusy(false);
    if (res.error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setText(body);
      toast.error(res.error);
    }
    else {
      setMessages(await listDmMessages(activeId));
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
      await reloadThreads();
      // @-mention notifications (group members or the peer in 1-1 chats)
      const targets = activeThread?.is_group
        ? groupMembers.filter((g) => g.user_id !== user.id)
        : activeThread
          ? [{ user_id: activeThread.peer_id, name: activeThread.peer_name }]
          : [];
      const lowerBody = body.toLowerCase();
      for (const target of targets) {
        const display = nicknames[target.user_id] || target.name;
        const first = display.split(" ")[0] ?? "";
        if (
          lowerBody.includes(`@${display.toLowerCase()}`) ||
          (first && lowerBody.includes(`@${first.toLowerCase()}`))
        ) {
          void notify({
            userId: target.user_id,
            title: `${profile?.full_name || profile?.username || "Someone"} mentioned you`,
            body: activeThread?.is_group ? "in a group chat" : "in your chat",
            type: "mention",
            link: `/messages?c=${activeId}`,
            actorId: user.id,
          });
        }
      }
    }
  };

  const sendPhoto = async (file: File) => {
    if (!user || !activeId || busy) return;
    setBusy(true);
    try {
      const url = await uploadPublicImage(file, "messages");
      const res = await sendDmMessage({ conversationId: activeId, senderId: user.id, body: "", imageUrl: url });
      if (res.error) toast.error(res.error);
      else {
        setMessages(await listDmMessages(activeId));
        await reloadThreads();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Photo upload failed");
    }
    setBusy(false);
  };

  const firstUnreadIdx = myLastReadAt
    ? messages.findIndex(
        (m) => m.sender_id !== user?.id && new Date(m.created_at) > new Date(myLastReadAt),
      )
    : -1;
  const lastOwnMessage = [...messages].reverse().find((m) => m.sender_id === user?.id);
  const seenLabel = (() => {
    if (!user || !activeId || !lastOwnMessage) return null;
    const thread = threads.find((t) => t.conversation_id === activeId);
    if (thread?.is_group) {
      const seenNames = groupMembers
        .filter(
          (g) =>
            g.user_id !== user.id &&
            g.last_read_at &&
            g.last_read_at >= lastOwnMessage.created_at,
        )
        .map((g) => g.name);
      if (!seenNames.length) return null;
      return seenNames.length > 2
        ? `Seen by ${seenNames.slice(0, 2).join(", ")} +${seenNames.length - 2}`
        : `Seen by ${seenNames.join(", ")}`;
    }
    return peerLastRead && peerLastRead >= lastOwnMessage.created_at ? "Seen" : null;
  })();
  const sharedMedia = messages.filter((m) => m.image_url).slice(-12).reverse();
  const displayNameOf = (member: { user_id: string; name: string }) =>
    nicknames[member.user_id] || member.name;
  const visibleMessages = chatSearch.trim()
    ? messages.filter((m) => (m.body ?? "").toLowerCase().includes(chatSearch.trim().toLowerCase()))
    : messages;
  const ownThemeCls = CHAT_THEMES.find((t) => t.id === chatThemeId)?.cls ?? CHAT_THEMES[0].cls;
  const mentionToken = activeThread?.is_group
    ? (text.match(/@([\p{L}\p{N}_]*)$/u)?.[1] ?? null)
    : null;
  const mentionSuggestions =
    mentionToken !== null && user
      ? groupMembers
          .filter(
            (g) =>
              g.user_id !== user.id &&
              displayNameOf(g).toLowerCase().includes(mentionToken.toLowerCase()),
          )
          .slice(0, 6)
      : [];

  if (!user) {
    return (
      <PageShell force="platform" hideChrome>
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="text-muted-foreground">Sign in to view messages.</p>
          <Button asChild className="mt-4"><Link to="/auth">Sign in</Link></Button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell force="platform" hideChrome>
      <div
        className={cn(
          "fixed inset-0 z-10 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-card pt-[env(safe-area-inset-top,0px)]",
          mobileChat ? "pb-0" : "pb-[env(safe-area-inset-bottom,0px)]",
        )}
      >
        {!mobileChat && (
          <header className="z-40 shrink-0 border-b border-border bg-card/95 backdrop-blur-md">
            <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-2 px-3">
              <div className="flex items-center gap-1.5">
                <Link
                  to="/"
                  aria-label="Back to home"
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span className="hidden min-[400px]:inline">Back</span>
                </Link>
                <h1 className="flex items-center gap-1 text-[15px] font-semibold text-foreground">
                  {profile?.username || profile?.full_name || "Messages"}
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </h1>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-10 w-10 shrink-0 rounded-full"
                aria-label="New message"
                onClick={() => { setComposeOpen(true); setComposeQ(""); }}
              >
                <Pencil className="h-5 w-5" />
              </Button>
            </div>
          </header>
        )}

        <div className={cn("mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-hidden", mobileChat ? "px-0 pt-0" : "px-2 pt-2 sm:px-4")}>
          {!mobileChat && (
            <>
              <div className="mb-2 shrink-0">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-10 rounded-full border-border bg-muted pl-9" />
                </div>
              </div>
              <div className="mb-1 flex shrink-0 items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => setTab("inbox")}
                  className={cn("min-h-[44px] text-[15px]", tab === "inbox" ? "font-bold text-foreground" : "font-medium text-muted-foreground")}
                >
                  Messages
                </button>
                <button
                  type="button"
                  onClick={() => setTab("requests")}
                  className={cn("min-h-[44px] text-[15px]", tab === "requests" ? "font-bold text-foreground" : "font-medium text-muted-foreground")}
                >
                  Requests{requests.length > 0 ? ` (${requests.length})` : ""}
                </button>
              </div>
              {tab === "inbox" && (
                <div className="mb-2 flex shrink-0 gap-4 overflow-x-auto overscroll-x-contain px-1 pb-1 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <button
                    type="button"
                    onClick={() => { setNoteDraft(myNote?.body ?? ""); setNoteOpen(true); }}
                    className="flex w-[68px] shrink-0 flex-col items-center gap-1.5"
                    aria-label="Share a note"
                  >
                    <span className="relative flex flex-col items-center">
                      <span className="z-10 -mb-1.5 line-clamp-2 max-w-[72px] rounded-2xl rounded-bl-md bg-muted px-2 py-1 text-center text-[10px] font-medium leading-tight text-foreground shadow-sm">
                        {myNote?.body || "What's new…"}
                      </span>
                      <Avatar className="h-12 w-12">
                        <AvatarImage src={profile?.avatar_url ?? undefined} />
                        <AvatarFallback>{(profile?.full_name || profile?.username || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                    </span>
                    <span className="text-[11px] text-muted-foreground">Your note</span>
                  </button>
                  {friendNotes
                    .filter((n) => n.user_id !== user.id)
                    .map((n) => (
                      <button
                        key={n.user_id}
                        type="button"
                        onClick={() => openThreadByPeer(n.user_id)}
                        className="flex w-[68px] shrink-0 flex-col items-center gap-1.5"
                      >
                        <span className="relative flex flex-col items-center">
                          <span className="z-10 -mb-1.5 line-clamp-2 max-w-[72px] rounded-2xl rounded-bl-md bg-muted px-2 py-1 text-center text-[10px] font-medium leading-tight text-foreground shadow-sm">
                            {n.body}
                          </span>
                          <span className="relative">
                            <Avatar className="h-12 w-12">
                              <AvatarImage src={n.avatar ?? undefined} />
                              <AvatarFallback>{(n.name || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            {onlineIds.has(n.user_id) ? (
                              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-background" aria-label="Active now" />
                            ) : null}
                          </span>
                        </span>
                        <span className="w-full truncate text-center text-[11px] text-muted-foreground">
                          {(n.name || "Player").split(" ")[0]}
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </>
          )}

          <div className={cn("flex min-h-0 flex-1 overflow-hidden", mobileChat ? "rounded-none border-0 bg-card" : "rounded-2xl border border-border bg-muted shadow-inner")}>
            <aside className={cn("flex h-full w-full min-h-0 flex-col border-r border-border md:w-[320px] md:shrink-0", mobileChat && "hidden md:flex")}>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
                {loading && <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>}
                {!loading && filteredList.length === 0 && (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    {query ? "No chats match." : tab === "requests" ? "No requests." : "No conversations yet. Tap New to message a player or organizer."}
                  </p>
                )}
                {filteredList.map((t) => {
                  const isOnline = onlineIds.has(t.peer_id);
                  const previewBody = t.last_body?.startsWith("__voice__:") ? "🎤 Voice message" : t.last_body || "Start chatting";
                  const previewText = isOnline
                    ? "Active now"
                    : `${t.last_sender_id === user.id ? "You: " : ""}${previewBody}`;
                  return (
                  <button key={t.conversation_id} type="button" onClick={() => openThread(t.conversation_id)} className={cn("flex w-full items-center gap-3 border-b border-border px-3 py-3 text-left hover:bg-muted", activeId === t.conversation_id && "bg-muted")}>
                    <span className="relative shrink-0">
                      <Avatar className="h-11 w-11">
                        <AvatarImage src={t.peer_avatar ?? undefined} />
                        <AvatarFallback>{t.peer_name.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      {isOnline ? (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-background" aria-label="Active now" />
                      ) : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className={cn("truncate text-sm", t.unread > 0 ? "font-semibold text-foreground" : "font-medium text-foreground")}>{peerNicknames[t.peer_id] || t.peer_name}</p>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {t.last_at ? <span className="text-[10px] text-muted-foreground">{relativeTime(t.last_at)}</span> : null}
                          {t.unread > 0 && <span className="h-2.5 w-2.5 rounded-full bg-sky-500" aria-label={`${t.unread} unread`} />}
                        </span>
                      </div>
                      <p className={cn("truncate text-xs", t.unread > 0 ? "font-medium text-foreground" : "text-muted-foreground")}>{previewText}</p>
                    </div>
                  </button>
                  );
                })}
              </div>
            </aside>

            <section
              className={cn("relative flex min-h-0 flex-1 flex-col bg-card", !mobileChat && "hidden md:flex", mobileChat && "fixed inset-0 z-[100] flex w-full animate-in slide-in-from-right duration-200 md:static md:z-auto md:h-auto md:max-h-none md:animate-none")}
              style={mobileChat ? { paddingBottom: kbInset, transition: "padding-bottom 0.12s ease-out" } : undefined}
            >
              {!activeThread ? (
                <div className="hidden flex-1 place-items-center p-6 md:grid">
                  <div className="flex flex-col items-center text-center">
                    <div className="grid h-24 w-24 place-items-center rounded-full border-2 border-foreground/80">
                      <Send className="-rotate-12 h-9 w-9 text-foreground" />
                    </div>
                    <h3 className="mt-5 text-xl font-semibold text-foreground">Your messages</h3>
                    <p className="mt-1.5 text-sm text-muted-foreground">Send a message to start a chat.</p>
                    <Button
                      type="button"
                      className="mt-4 rounded-lg bg-sky-500 px-5 font-semibold text-white hover:bg-sky-600"
                      onClick={() => { setComposeOpen(true); setComposeQ(""); }}
                    >
                      Send message
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 items-center gap-0.5 border-b border-border bg-card px-1.5 py-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))] md:px-2 md:pt-2.5">
                    <Button type="button" size="sm" variant="ghost" className="h-10 shrink-0 gap-1 rounded-full px-2.5 text-sm font-medium md:hidden" aria-label="Back to conversations" onClick={closeChat}>
                      <ArrowLeft className="h-5 w-5" />
                      <span className="hidden min-[400px]:inline">Back</span>
                    </Button>
                    <Link to="/members/$id" params={{ id: activeThread.peer_id }} className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="relative shrink-0">
                        <Avatar className="h-9 w-9">
                          <AvatarImage src={activeThread.peer_avatar ?? undefined} />
                          <AvatarFallback>{activeThread.peer_name.slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        {onlineIds.has(activeThread.peer_id) ? (
                          <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background" aria-label="Active now" />
                        ) : null}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{peerNicknames[activeThread.peer_id] || activeThread.peer_name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {peerTyping ? (
                            <span className="font-medium text-sky-600 dark:text-sky-300">typing…</span>
                          ) : onlineIds.has(activeThread.peer_id) ? (
                            "Active now"
                          ) : activeThread.status === "request" ? (
                            "Message request"
                          ) : (
                            "Active"
                          )}
                        </p>
                      </div>
                    </Link>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10 shrink-0 rounded-full"
                      aria-label="Voice call"
                      onClick={() => toast.message("Voice calls are not available yet")}
                    >
                      <Phone className="h-5 w-5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10 shrink-0 rounded-full"
                      aria-label="Video call"
                      onClick={() => toast.message("Video calls are not available yet")}
                    >
                      <Video className="h-5 w-5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10 shrink-0 rounded-full"
                      aria-label="Conversation information"
                      onClick={() => setInfoOpen(true)}
                    >
                      <Info className="h-5 w-5" />
                    </Button>
                  </div>

                  <div
                    className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-3 [-webkit-overflow-scrolling:touch]"
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
                    }}
                  >
                    {visibleMessages.map((m, idx) => {
                      if (m.deleted_at) return null;
                      const mine = m.sender_id === user.id;
                      const day = new Date(m.created_at).toDateString();
                      const prevDay = idx > 0 ? new Date(visibleMessages[idx - 1]!.created_at).toDateString() : null;
                      const showDay = day !== prevDay;
                      const gapMs = idx > 0 ? +new Date(m.created_at) - +new Date(visibleMessages[idx - 1]!.created_at) : 0;
                      const showTime = !showDay && gapMs > 5 * 60_000;
                      const isFirstUnread = idx === firstUnreadIdx && idx >= 0 && !chatSearch.trim();
                      const senderInfo =
                        !mine && activeThread.is_group
                          ? groupMembers.find((g) => g.user_id === m.sender_id)
                          : undefined;
                      const showSenderName =
                        !!senderInfo &&
                        (idx === 0 || visibleMessages[idx - 1]?.sender_id !== m.sender_id || showDay || showTime || isFirstUnread);
                      const sharedPostId = m.body?.startsWith("Shared a post")
                        ? m.body.match(/\/posts\/([0-9a-f-]{36})/i)?.[1]
                        : undefined;
                      return (
                        <div key={m.id} className="contents">
                          {showDay ? (
                            <div className="flex justify-center py-1.5">
                              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {new Date(m.created_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                              </span>
                            </div>
                          ) : showTime ? (
                            <div className="flex justify-center py-1">
                              <span className="text-[11px] text-muted-foreground">{formatMsgTime(m.created_at)}</span>
                            </div>
                          ) : null}
                          {isFirstUnread ? (
                            <div className="flex items-center gap-3 py-1.5" aria-label="New messages">
                              <span className="h-px flex-1 bg-border" />
                              <span className="text-[11px] font-medium text-muted-foreground">New messages</span>
                              <span className="h-px flex-1 bg-border" />
                            </div>
                          ) : null}
                          {showSenderName && senderInfo ? (
                            <p className="px-1 text-[11px] font-medium text-muted-foreground">{displayNameOf(senderInfo)}</p>
                          ) : null}
                        <div className={cn("flex items-end gap-1.5", mine ? "justify-end" : "justify-start")}>
                          {!mine && senderInfo ? (
                            <Avatar className="h-7 w-7 shrink-0">
                              <AvatarImage src={senderInfo.avatar ?? undefined} />
                              <AvatarFallback className="text-[9px]">{senderInfo.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                          ) : null}
                          <div
                            className={cn("relative max-w-[85%] rounded-[18px] px-3 py-2 text-[15px]", mine ? `bg-gradient-to-br ${ownThemeCls} text-white rounded-br-md` : "bg-muted text-foreground rounded-bl-md")}
                            title="Double-click to react"
                            onDoubleClick={() => {
                              const next = m.reaction ? null : quickReact;
                              setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reaction: next } : x)));
                              void reactToDm(m.id, next);
                            }}
                          >
                            {sharedPostId ? (
                              <SharedPostCard postId={sharedPostId} title={m.body ?? undefined} />
                            ) : m.body?.startsWith("__voice__:") ? (
                              <audio controls preload="metadata" src={m.body.slice("__voice__:".length)} className="w-[210px] max-w-full" aria-label="Voice message" />
                            ) : m.body ? (
                              <p className="whitespace-pre-wrap break-words">{m.body}</p>
                            ) : null}
                            {m.image_url && !m.body?.startsWith("__voice__:") && <img src={m.image_url} alt="" className="mt-1 max-h-48 rounded-lg object-cover" />}
                            {m.reaction ? (
                              <span className="absolute -bottom-2 right-2 rounded-full bg-card px-1 text-[11px] leading-4 shadow ring-1 ring-border">
                                {m.reaction}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        </div>
                      );
                    })}
                    {seenLabel ? (
                      <p className="px-1 pt-1 text-right text-[11px] text-muted-foreground">{seenLabel}</p>
                    ) : null}
                    <div ref={bottomRef} />
                  </div>

                  {emojiOpen && !voiceRecording ? (
                    <div className="flex shrink-0 flex-wrap gap-1 border-t border-border bg-card px-3 py-2">
                      {["😀", "😂", "😍", "🔥", "👍", "❤️", "😮", "😢", "🙏", "🎉", "💯", "👀", "🏆", "⚽"].map((em) => (
                        <button
                          key={em}
                          type="button"
                          aria-label={`Insert ${em}`}
                          onClick={() => setText((prev) => prev + em)}
                          className="grid h-9 w-9 place-items-center rounded-full text-lg transition hover:bg-muted"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="relative flex shrink-0 items-end gap-1.5 border-t border-border bg-card/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
                    {mentionSuggestions.length > 0 ? (
                      <div className="absolute inset-x-2 bottom-full z-30 mb-1 overflow-hidden rounded-2xl border border-border bg-popover shadow-xl">
                        {mentionSuggestions.map((g) => (
                          <button
                            key={g.user_id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setText((prev) => prev.replace(/@([\p{L}\p{N}_]*)$/u, `@${displayNameOf(g)} `));
                            }}
                            className="flex min-h-[48px] w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-muted"
                          >
                            <Avatar className="h-8 w-8 shrink-0">
                              <AvatarImage src={g.avatar ?? undefined} />
                              <AvatarFallback className="text-[9px]">{displayNameOf(g).slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <span className="truncate text-sm font-medium text-foreground">{displayNameOf(g)}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void sendPhoto(f); e.target.value = ""; }} />
                    <div className={cn("flex min-h-[44px] min-w-0 flex-1 items-center gap-0.5 rounded-full border border-border bg-card py-1 pl-1 pr-1.5", voiceRecording && "hidden")}>
                      <button
                        type="button"
                        aria-label="Emoji"
                        aria-expanded={emojiOpen}
                        onClick={() => setEmojiOpen((v) => !v)}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      >
                        <Smile className="h-5 w-5" />
                      </button>
                      <Input
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="Message…"
                        enterKeyHint="send"
                        autoComplete="off"
                        className="h-8 border-0 bg-transparent px-0 text-[15px] shadow-none focus-visible:ring-0"
                        onFocus={() => window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 350)}
                        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                      />
                      <button
                        type="button"
                        aria-label="Send photo"
                        disabled={busy}
                        onClick={() => photoInputRef.current?.click()}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        <ImagePlus className="h-5 w-5" />
                      </button>
                    </div>
                    {text.trim() ? (
                      <Button type="button" size="icon" disabled={busy} onClick={() => void send()} className="mb-0.5 h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-sky-500 to-violet-600 text-white transition-colors" aria-label="Send message">
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    ) : (
                      <VoiceRecorderButton
                        disabled={busy}
                        onRecordingChange={setVoiceRecording}
                        onSend={async (file) => {
                          if (!activeId || !user) return;
                          setBusy(true);
                          try {
                            const url = await uploadVoiceFile(file, user.id);
                            const res = await sendDmMessage({
                              conversationId: activeId,
                              senderId: user.id,
                              body: `__voice__:${url}`,
                            });
                            if (res.error) toast.error(res.error);
                            else {
                              setMessages(await listDmMessages(activeId));
                              setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
                              await reloadThreads();
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    )}
                  </div>

                  {infoOpen ? (
                    <aside className="absolute inset-y-0 right-0 z-30 flex w-[320px] max-w-[88vw] flex-col border-l border-border bg-card shadow-2xl" aria-label="Conversation information">
                      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                        <h3 className="text-sm font-semibold text-foreground">Details</h3>
                        <button
                          type="button"
                          aria-label="Close details"
                          onClick={() => setInfoOpen(false)}
                          className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        >
                          <X className="h-5 w-5" />
                        </button>
                      </div>
                      <div className="min-h-0 flex-1 overflow-y-auto p-4">
                        <div className="flex flex-col items-center text-center">
                          <span className="relative">
                            <Avatar className="h-20 w-20">
                              <AvatarImage src={activeThread.peer_avatar ?? undefined} />
                              <AvatarFallback className="text-lg">{activeThread.peer_name.slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            {onlineIds.has(activeThread.peer_id) ? (
                              <span className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-emerald-500 ring-2 ring-card" aria-label="Active now" />
                            ) : null}
                          </span>
                          <p className="mt-3 font-semibold text-foreground">{activeThread.peer_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {peerTyping ? "typing…" : onlineIds.has(activeThread.peer_id) ? "Active now" : "NepARENA member"}
                          </p>
                          <Link
                            to="/members/$id"
                            params={{ id: activeThread.peer_id }}
                            className="mt-3 inline-flex min-h-[44px] items-center rounded-full border border-border px-4 text-sm font-semibold transition hover:bg-muted"
                          >
                            View profile
                          </Link>
                        </div>

                        <div className="mt-5 space-y-1 border-t border-border pt-4">
                          <button
                            type="button"
                            aria-pressed={muted}
                            onClick={() => {
                              const next = !muted;
                              setMuted(next);
                              try {
                                localStorage.setItem(`dm-muted:${activeId}`, next ? "1" : "0");
                              } catch {
                                /* ignore */
                              }
                              toast.message(next ? "Notifications muted for this chat" : "Notifications on for this chat");
                            }}
                            className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2.5 text-left text-sm font-medium transition hover:bg-muted"
                          >
                            {muted ? <BellOff className="h-5 w-5 text-muted-foreground" /> : <Bell className="h-5 w-5 text-muted-foreground" />}
                            <span className="flex-1">Mute notifications</span>
                            <span
                              className={cn(
                                "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                                muted ? "bg-sky-500" : "bg-muted-foreground/30",
                              )}
                              aria-hidden
                            >
                              <span
                                className={cn(
                                  "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
                                  muted ? "left-[22px]" : "left-0.5",
                                )}
                              />
                            </span>
                          </button>
                        </div>

                        <div className="mt-5 border-t border-border pt-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Chat theme</h4>
                          <div className="flex flex-wrap gap-2">
                            {CHAT_THEMES.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                title={t.label}
                                aria-label={`${t.label} theme`}
                                aria-pressed={chatThemeId === t.id}
                                onClick={() => {
                                  setChatThemeId(t.id);
                                  try {
                                    localStorage.setItem(`dm-theme:${activeId}`, t.id);
                                  } catch {
                                    /* ignore */
                                  }
                                }}
                                className={cn(
                                  "h-10 w-10 rounded-full bg-gradient-to-br transition ring-offset-2 ring-offset-card",
                                  t.cls,
                                  chatThemeId === t.id && "scale-110 ring-2 ring-sky-500",
                                )}
                              />
                            ))}
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {CHAT_THEMES.find((t) => t.id === chatThemeId)?.label ?? "Default"} bubbles in this chat
                          </p>
                        </div>

                        <div className="mt-5 border-t border-border pt-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Double-tap reaction</h4>
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_REACTIONS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                aria-label={`Quick reaction ${em}`}
                                aria-pressed={quickReact === em}
                                onClick={() => {
                                  setQuickReact(em);
                                  try {
                                    localStorage.setItem(`dm-quickreact:${activeId}`, em);
                                  } catch {
                                    /* ignore */
                                  }
                                }}
                                className={cn(
                                  "grid h-10 w-10 place-items-center rounded-full text-lg transition",
                                  quickReact === em ? "bg-sky-500/15 ring-2 ring-sky-500" : "hover:bg-muted",
                                )}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="mt-5 border-t border-border pt-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Search in conversation</h4>
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              value={chatSearch}
                              onChange={(e) => setChatSearch(e.target.value)}
                              placeholder="Search messages…"
                              className="min-h-[44px] rounded-full border-border bg-muted pl-9"
                              aria-label="Search in conversation"
                            />
                          </div>
                          {chatSearch.trim() ? (
                            <p className="mt-1.5 text-[11px] text-muted-foreground">
                              {visibleMessages.length} result{visibleMessages.length === 1 ? "" : "s"}{" "}
                              <button
                                type="button"
                                className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
                                onClick={() => setChatSearch("")}
                              >
                                Clear
                              </button>
                            </p>
                          ) : null}
                        </div>

                        {!activeThread.is_group ? (
                          <div className="mt-5 border-t border-border pt-4">
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nickname</h4>
                            <form
                              className="flex gap-1.5"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const next = { ...peerNicknames };
                                const clean = peerNickDraft.trim();
                                if (clean) next[activeThread.peer_id] = clean;
                                else delete next[activeThread.peer_id];
                                setPeerNicknames(next);
                                try {
                                  localStorage.setItem("neparena-nicknames", JSON.stringify(next));
                                } catch {
                                  /* ignore */
                                }
                                toast.success(clean ? "Nickname saved" : "Nickname cleared");
                              }}
                            >
                              <Input
                                value={peerNickDraft}
                                onChange={(e) => setPeerNickDraft(e.target.value)}
                                placeholder={activeThread.peer_name}
                                maxLength={24}
                                className="h-10 min-w-0 flex-1 rounded-full border-border bg-muted text-sm"
                                aria-label="Nickname for this chat"
                              />
                              <Button type="submit" size="sm" className="h-10 shrink-0 rounded-full bg-sky-500 text-white hover:bg-sky-600">
                                Save
                              </Button>
                            </form>
                            <p className="mt-1 text-[11px] text-muted-foreground">Only you see this name for this chat.</p>
                          </div>
                        ) : null}

                        <div className="mt-5 border-t border-border pt-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shared media</h4>
                          {sharedMedia.length ? (
                            <div className="grid grid-cols-3 gap-1.5">
                              {sharedMedia.map((m) => (
                                <a key={m.id} href={m.image_url ?? undefined} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg">
                                  <img src={m.image_url ?? undefined} alt="" className="aspect-square w-full object-cover transition hover:opacity-90" loading="lazy" />
                                </a>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">No shared media yet.</p>
                          )}
                        </div>

                        {activeThread.is_group && groupMembers.length ? (
                          <div className="mt-5 border-t border-border pt-4">
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Members</h4>
                            <div className="space-y-2">
                              {groupMembers.map((g) => {
                                const nick = nicknames[g.user_id];
                                const editing = editingNickFor === g.user_id;
                                return (
                                  <div key={g.user_id} className="rounded-xl px-1.5 py-1 transition hover:bg-muted">
                                    <div className="flex min-h-[44px] items-center gap-2.5">
                                      <Link to="/members/$id" params={{ id: g.user_id }} className="flex min-w-0 flex-1 items-center gap-2.5">
                                        <Avatar className="h-8 w-8 shrink-0">
                                          <AvatarImage src={g.avatar ?? undefined} />
                                          <AvatarFallback className="text-[9px]">{(nick || g.name).slice(0, 2).toUpperCase()}</AvatarFallback>
                                        </Avatar>
                                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                          {nick || g.name}
                                          {nick && nick !== g.name ? (
                                            <span className="text-muted-foreground"> ({g.name})</span>
                                          ) : null}
                                        </span>
                                      </Link>
                                      {g.is_creator ? (
                                        <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">Creator</span>
                                      ) : null}
                                      {g.user_id !== user.id ? (
                                        <button
                                          type="button"
                                          aria-label={`Edit nickname for ${g.name}`}
                                          onClick={() => {
                                            setEditingNickFor(editing ? null : g.user_id);
                                            setNickDraft(nick ?? "");
                                          }}
                                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-background hover:text-foreground"
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                      ) : null}
                                    </div>
                                    {editing ? (
                                      <form
                                        className="mt-1 flex items-center gap-1.5 pl-10"
                                        onSubmit={(e) => {
                                          e.preventDefault();
                                          const next = { ...nicknames };
                                          const clean = nickDraft.trim();
                                          if (clean) next[g.user_id] = clean;
                                          else delete next[g.user_id];
                                          setNicknames(next);
                                          try {
                                            localStorage.setItem(`dm-nicks:${activeId}`, JSON.stringify(next));
                                          } catch {
                                            /* ignore */
                                          }
                                          setEditingNickFor(null);
                                        }}
                                      >
                                        <Input
                                          value={nickDraft}
                                          onChange={(e) => setNickDraft(e.target.value)}
                                          placeholder="Nickname"
                                          maxLength={24}
                                          autoFocus
                                          className="h-9 min-w-0 flex-1 rounded-full border-border bg-muted text-sm"
                                          aria-label={`Nickname for ${g.name}`}
                                        />
                                        <Button type="submit" size="sm" className="h-9 shrink-0 rounded-full bg-sky-500 text-white hover:bg-sky-600">
                                          Save
                                        </Button>
                                      </form>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </aside>
                  ) : null}
                </>
              )}
            </section>
          </div>
        </div>

        {noteOpen && (
          <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={() => setNoteOpen(false)}>
            <div
              className="w-full max-w-sm rounded-t-3xl border border-border bg-card p-4 shadow-2xl sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Share a note"
            >
              <div className="mb-3 flex items-center gap-3">
                <Avatar className="h-11 w-11">
                  <AvatarImage src={profile?.avatar_url ?? undefined} />
                  <AvatarFallback>{(profile?.full_name || profile?.username || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-foreground">Share a note</h2>
                  <p className="text-[11px] text-muted-foreground">Your note will be visible to your chats for 24 hours.</p>
                </div>
              </div>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value.slice(0, 60))}
                placeholder="What's new…"
                rows={3}
                maxLength={60}
                autoFocus
                className="min-h-[44px] w-full resize-none rounded-2xl bg-muted px-4 py-3 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    document.getElementById("note-share-btn")?.click();
                  }
                }}
              />
              <p className="mt-1 text-right text-[10px] text-muted-foreground">{noteDraft.length}/60</p>
              <div className="mt-3 flex items-center gap-2">
                {myNote ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-rose-600 dark:text-rose-400"
                    disabled={noteBusy}
                    onClick={() => {
                      void (async () => {
                        if (!user) return;
                        setNoteBusy(true);
                        try {
                          await deleteMyNote(user.id);
                          setMyNoteState(null);
                          setNoteDraft("");
                          setNoteOpen(false);
                        } catch {
                          toast.error("Could not delete note");
                        } finally {
                          setNoteBusy(false);
                        }
                      })();
                    }}
                  >
                    Delete note
                  </Button>
                ) : null}
                <span className="flex-1" />
                <Button type="button" variant="ghost" size="sm" onClick={() => setNoteOpen(false)} disabled={noteBusy}>
                  Cancel
                </Button>
                <Button
                  id="note-share-btn"
                  type="button"
                  size="sm"
                  className="rounded-lg bg-sky-500 px-4 font-semibold text-white hover:bg-sky-600"
                  disabled={noteBusy || !noteDraft.trim()}
                  onClick={() => {
                    void (async () => {
                      if (!user) return;
                      setNoteBusy(true);
                      try {
                        const res = await setMyNote(user.id, noteDraft);
                        if (res.error) {
                          toast.error(
                            /user_notes|does not exist|schema cache/i.test(res.error)
                              ? "Notes aren't enabled in the database yet."
                              : res.error,
                          );
                          return;
                        }
                        const now = new Date().toISOString();
                        setMyNoteState({
                          user_id: user.id,
                          body: noteDraft.trim().slice(0, 60),
                          created_at: now,
                          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
                        });
                        setNoteOpen(false);
                      } finally {
                        setNoteBusy(false);
                      }
                    })();
                  }}
                >
                  {noteBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                  Share
                </Button>
              </div>
            </div>
          </div>
        )}

        {composeOpen && (
          <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
            <div className="flex max-h-[min(88dvh,560px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border bg-card shadow-2xl sm:rounded-3xl">
              <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-3">
                <h2 className="flex-1 text-sm font-semibold text-foreground">New message</h2>
                <button type="button" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close" onClick={() => setComposeOpen(false)}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="shrink-0 border-b border-border px-3 py-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={composeQ} onChange={(e) => setComposeQ(e.target.value)} placeholder="Search people or organizers…" autoFocus className="h-10 rounded-xl border-border bg-muted pl-9" />
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">Message a player or organizer — same thread on their page</p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {!composeQ.trim() && followedOrgs.length > 0 && (
                  <p className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Organizers</p>
                )}
                {composeResults.length === 0 && (
                  <p className="px-4 py-10 text-center text-sm text-muted-foreground">{composeQ.trim() ? "No matches" : "Type a name to find people or organizers"}</p>
                )}
                {composeResults.map((r) => (
                  <button key={`${r.kind}-${r.id}`} type="button" disabled={composeBusy} onClick={() => void startChatWithPeer(r.peerId, r.name)} className="flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left hover:bg-muted disabled:opacity-50">
                    <div className="relative">
                      <Avatar className="h-11 w-11 rounded-xl">
                        <AvatarImage src={r.avatar ?? undefined} className="rounded-xl object-cover" />
                        <AvatarFallback className="rounded-xl">{r.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      {r.kind === "organizer" && (
                        <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-md border border-border bg-sky-500 text-white">
                          <Building2 className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1 truncate text-sm font-medium text-muted-foreground">
                        <span className="truncate">{r.name}</span>
                        {r.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{r.subtitle}</p>
                    </div>
                    {composeBusy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" /> : <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </PageShell>
  );
}
