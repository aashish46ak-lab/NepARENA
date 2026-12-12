import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";
import { uploadPublicImage } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { MessageCircle, Send, X, ImagePlus, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { getOrCreateDm, listDmMessages, sendDmMessage } from "@/lib/dm";
import { VoiceRecorderButton, uploadVoiceFile } from "@/components/VoiceRecorder";
import { sanitizeUuid } from "@/lib/security";

type Msg = {
  id: string;
  body: string;
  image_url: string | null;
  is_from_organizer: boolean;
  created_at: string;
  sender_name: string | null;
};

/**
 * Messenger-style chat with an organizer (follower \u2194 organizer).
 * Dual-writes to platform DM (owner) so the same thread appears in Messages.
 *
 * mode: "button" | "fab" \u2192 modal; "panel" \u2192 embedded tab (keyboard-aware).
 */
export function OrganizerChat({
  organizerId,
  organizerName,
  organizerLogo,
  organizerOwnerId,
  mode = "button",
  className,
}: {
  organizerId: string;
  organizerName: string;
  organizerLogo?: string | null;
  organizerOwnerId?: string | null;
  mode?: "button" | "fab" | "panel";
  className?: string;
}) {
  const { user, profile } = useAuth();
  const safeOrganizerId = sanitizeUuid(organizerId);
  const isPanel = mode === "panel";
  const [open, setOpen] = useState(isPanel);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [unread, setUnread] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRootRef = useRef<HTMLDivElement>(null);
  const [kbInset, setKbInset] = useState(0);

  const displayName =
    profile?.full_name ||
    profile?.username ||
    user?.email?.split("@")[0] ||
    "Player";

  const load = useCallback(async () => {
    if (!user) {
      setMessages([]);
      setUnread(0);
      return;
    }
    setLoading(true);
    try {
      let list: Msg[] = [];

      const { data, error } = await supabase
        .from("organizer_messages")
        .select("id, body, image_url, is_from_organizer, created_at, sender_name")
        .eq("organizer_id", organizerId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: true })
        .limit(120);

      if (!error && data) {
        list = data as Msg[];
      } else {
        const { data: plat } = await supabase
          .from("platform_messages")
          .select("id, body, is_from_admin, created_at")
          .eq("user_id", user.id)
          .ilike("body", `[org:${safeOrganizerId}]%`)
          .order("created_at", { ascending: true })
          .limit(80);

        list = ((plat ?? []) as { id: string; body: string; is_from_admin: boolean; created_at: string }[]).map(
          (m) => ({
            id: m.id,
            body: m.body.replace(`[org:${organizerId}] `, ""),
            image_url: null as string | null,
            is_from_organizer: m.is_from_admin,
            created_at: m.created_at,
            sender_name: null as string | null,
          }),
        );
      }

      if (organizerOwnerId && organizerOwnerId !== user.id) {
        try {
          const cid = await getOrCreateDm(organizerOwnerId);
          if (cid) {
            const dm = await listDmMessages(cid, 120);
            const seen = new Set(
              list.map((m) => `${m.created_at}|${(m.body || "").slice(0, 80)}|${m.image_url || ""}`),
            );
            for (const m of dm) {
              if (m.deleted_at) continue;
              const key = `${m.created_at}|${(m.body || "").slice(0, 80)}|${m.image_url || ""}`;
              if (seen.has(key)) continue;
              seen.add(key);
              list.push({
                id: `dm-${m.id}`,
                body: m.body || (m.image_url ? "Photo" : ""),
                image_url: m.image_url ?? null,
                is_from_organizer: m.sender_id === organizerOwnerId,
                created_at: m.created_at,
                sender_name: m.sender_id === organizerOwnerId ? organizerName : null,
              });
            }
            list.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
          }
        } catch {
          /* non-fatal */
        }
      }

      setMessages(list);
      const orgSide = list.filter((m) => m.is_from_organizer);
      setUnread(!open && !isPanel && orgSide.length ? Math.min(orgSide.length, 99) : 0);
      if (open || isPanel) setUnread(0);
    } finally {
      setLoading(false);
    }
  }, [user, organizerId, organizerOwnerId, organizerName, open, isPanel]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`org-chat-${organizerId}-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "organizer_messages" },
        () => void load(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "platform_messages",
          filter: `user_id=eq.${user.id}`,
        },
        () => void load(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dm_messages" },
        () => void load(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [user?.id, organizerId, load]);

  useEffect(() => {
    if (open || isPanel) {
      setUnread(0);
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [open, isPanel, messages.length]);

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  useEffect(() => {
    if (!isPanel) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 40 ? inset : 0);
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ block: "end" });
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [isPanel]);

  const send = async (override?: { photoFile?: File | null }) => {
    if (!user) {
      toast.message("Sign in to message the organizer");
      return;
    }
    const body = text.trim();
    const photoToSend = override?.photoFile !== undefined ? override.photoFile : photo;
    if (!body && !photoToSend) return;
    setBusy(true);
    try {
      let image_url: string | null = null;
      let voiceBody: string | null = null;
      if (photoToSend && photoToSend.type.startsWith("audio")) {
        voiceBody = `__voice__:${await uploadVoiceFile(photoToSend, user.id)}`;
      } else if (photoToSend) {
        image_url = await uploadPublicImage(photoToSend, "messages");
      }

      const row = {
        organizer_id: organizerId,
        user_id: user.id,
        body: voiceBody || body || (image_url ? "Photo" : ""),
        image_url,
        is_from_organizer: false,
        sender_name: displayName,
        read_by_organizer: false,
        read_by_user: true,
      };

      const { error } = await supabase.from("organizer_messages").insert(row);
      if (error) {
        const { error: e2 } = await supabase.from("platform_messages").insert({
          user_id: user.id,
          body: `[org:${organizerId}] ${voiceBody || body || "Photo"}`,
          is_from_admin: false,
          read_by_admin: false,
          read_by_user: true,
        });
        if (e2) throw e2;
      }

      if (organizerOwnerId && organizerOwnerId !== user.id) {
        try {
          const cid = await getOrCreateDm(organizerOwnerId);
          if (cid) {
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
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
      if (sameDay) {
        return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      }
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  };

  const chatBody = (
    <div
      ref={isPanel ? panelRootRef : undefined}
      className={cn(
        "flex flex-col overflow-hidden border border-border bg-card",
        isPanel
          ? "min-h-0 w-full rounded-2xl shadow-[0_0_0_1px_rgba(255,255,255,0.03)]"
          : "h-[min(92vh,560px)] w-full max-w-md rounded-t-3xl shadow-2xl sm:rounded-3xl",
        className,
      )}
      style={
        isPanel
          ? {
              height: kbInset > 0 ? `calc(100% - ${kbInset}px)` : "100%",
              maxHeight: kbInset > 0 ? `calc(100% - ${kbInset}px)` : "100%",
              transition: "height 0.12s ease-out",
            }
          : undefined
      }
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-gradient-to-r from-sky-500/10 via-transparent to-violet-500/10 px-4 py-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-card ring-1 ring-border">
          {organizerLogo ? (
            <img src={organizerLogo} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="text-sm font-bold text-sky-200">
              {(organizerName || "?").slice(0, 2).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{organizerName}</p>
          <p className="text-[11px] text-muted-foreground">
            Direct line \u00b7 you appear as {displayName}
          </p>
        </div>
        {!isPanel && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-muted-foreground"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-3">
        {!user && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-muted px-4 py-10 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-full bg-muted">
              <Lock className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground">Sign in to message this organizer</p>
            <Link
              to="/auth"
              className="rounded-full bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400"
            >
              Sign in
            </Link>
          </div>
        )}

        {user && loading && messages.length === 0 && (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-sky-600 dark:text-sky-400" />
          </div>
        )}

        {user && !loading && messages.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <MessageCircle className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">Start the conversation</p>
            <p className="max-w-[220px] text-xs text-muted-foreground">
              Messages go to {organizerName} and also show in your platform Messages.
            </p>
          </div>
        )}

        {messages.map((m) => {
          const mine = !m.is_from_organizer;
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[82%] space-y-1 rounded-2xl px-3 py-2 text-sm shadow-sm",
                  mine
                    ? "rounded-br-md bg-sky-500 text-white"
                    : "rounded-bl-md border border-border bg-muted text-muted-foreground",
                )}
              >
                {!mine && m.sender_name && (
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-300/90">
                    {m.sender_name}
                  </p>
                )}
                {m.image_url && (
                  <img
                    src={m.image_url}
                    alt=""
                    className="mb-1 max-h-48 w-full rounded-xl object-cover"
                  />
                )}
                {m.body?.startsWith("__voice__:") ? (
                  <audio controls preload="metadata" src={m.body.slice("__voice__:".length)} className="w-[200px] max-w-full" aria-label="Voice message" />
                ) : m.body && m.body !== "Photo" ? (
                  <p className="whitespace-pre-wrap break-words leading-snug">{m.body}</p>
                ) : null}
                <p
                  className={cn(
                    "text-right text-[10px]",
                    mine ? "text-foreground/70" : "text-muted-foreground",
                  )}
                >
                  {formatTime(m.created_at)}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div
        className="shrink-0 border-t border-border bg-card px-3 pt-2.5 pb-3"
        style={
          isPanel
            ? { paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }
            : undefined
        }
      >
        {!user ? (
          <p className="text-center text-xs text-muted-foreground">Sign in to send a message</p>
        ) : (
          <>
            {preview && (
              <div className="mb-2 flex items-center gap-2">
                <img src={preview} alt="" className="h-14 w-14 rounded-lg object-cover ring-1 ring-border" />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-600 dark:text-red-300"
                >
                  Remove
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-border hover:text-muted-foreground"
                aria-label="Add photo"
              >
                <ImagePlus className="h-4 w-4" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setPhoto(f);
                  e.target.value = "";
                }}
              />
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={`Message ${organizerName}\u2026`}
                enterKeyHint="send"
                autoComplete="off"
                className="min-h-10 flex-1 rounded-xl border border-border bg-muted px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-sky-400/40 sm:text-sm"
              />
              {text.trim() || photo ? (
                <Button
                  size="icon"
                  disabled={busy}
                  onClick={() => void send()}
                  className="h-10 w-10 shrink-0 bg-sky-500 text-white hover:bg-sky-400 disabled:opacity-40"
                  aria-label="Send message"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              ) : (
                <VoiceRecorderButton
                  disabled={busy}
                  onSend={async (file) => {
                    await send({ photoFile: file });
                  }}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );

  if (isPanel) {
    return chatBody;
  }

  const trigger = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className={
        mode === "fab"
          ? "fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-foreground text-black shadow-xl ring-1 ring-border"
          : "relative inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted"
      }
      aria-label={`Message ${organizerName}`}
    >
      <MessageCircle className={mode === "fab" ? "h-6 w-6" : "h-3.5 w-3.5"} />
      {mode === "button" && <span>Message</span>}
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );

  return (
    <>
      {trigger}
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          {chatBody}
        </div>
      )}
    </>
  );
}
