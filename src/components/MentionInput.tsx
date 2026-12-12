import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { notify } from "@/lib/notifications";
import { ilikePattern } from "@/lib/security";
import { cn } from "@/lib/utils";

export type MentionUser = {
  id: string;
  username: string | null;
  name: string;
  avatar: string | null;
};

const TRAILING_MENTION_RE = /@([\p{L}\p{N}_]*)$/u;

/** Usernames mentioned in a piece of text (unique, lowercase). */
export function extractMentionUsernames(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/@([\p{L}\p{N}_]+)/gu)) {
    out.add(m[1].toLowerCase());
  }
  return [...out];
}

/**
 * Sends "X mentioned you" notifications for every @username in `text`
 * (excluding the actor). Resolves usernames against profiles; silently
 * ignores mentions that don't match a real account.
 */
export async function notifyMentionsInText(
  text: string,
  opts: { actorId: string; actorName?: string | null; link: string; contextLabel: string },
): Promise<void> {
  const usernames = extractMentionUsernames(text);
  if (!usernames.length) return;
  try {
    const { data } = await supabase
      .from("profiles")
      .select("id, username")
      .in("username", usernames)
      .limit(20);
    for (const row of (data ?? []) as { id: string; username: string | null }[]) {
      if (row.id === opts.actorId) continue;
      await notify({
        userId: row.id,
        title: `${opts.actorName || "Someone"} mentioned you`,
        body: opts.contextLabel,
        type: "mention",
        link: opts.link,
        actorId: opts.actorId,
      });
    }
  } catch {
    /* non-fatal */
  }
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  currentUserId?: string | null;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
  onSubmit?: () => void;
};

/**
 * Text input/textarea with @-mention autocomplete (Instagram/Facebook style):
 * typing @ shows matching people; picking one inserts `@username `.
 */
export function MentionInput({
  value,
  onChange,
  placeholder,
  currentUserId,
  multiline = false,
  rows = 4,
  maxLength,
  autoFocus,
  className,
  inputClassName,
  onSubmit,
}: Props) {
  const [suggestions, setSuggestions] = useState<MentionUser[]>([]);
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const handleChange = (next: string) => {
    onChange(next);
    const match = next.match(TRAILING_MENTION_RE);
    if (!match) {
      setOpen(false);
      setSuggestions([]);
      return;
    }
    const token = match[1] ?? "";
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void (async () => {
        let q = supabase
          .from("profiles")
          .select("id, username, full_name, avatar_url")
          .ilike("username", ilikePattern(token || " "))
          .limit(6);
        if (currentUserId) q = q.neq("id", currentUserId);
        const { data } = await q;
        const rows = ((data ?? []) as { id: string; username: string | null; full_name: string | null; avatar_url: string | null }[])
          .filter((r) => r.username)
          .map((r) => ({
            id: r.id,
            username: r.username,
            name: r.full_name?.trim() || r.username || "Player",
            avatar: r.avatar_url ?? null,
          }));
        setSuggestions(rows);
        setOpen(rows.length > 0);
      })();
    }, 180);
  };

  const pick = (u: MentionUser) => {
    if (!u.username) return;
    const next = value.replace(TRAILING_MENTION_RE, `@${u.username} `);
    onChange(next);
    setOpen(false);
    setSuggestions([]);
  };

  const sharedProps = {
    value,
    placeholder,
    maxLength,
    autoFocus,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => handleChange(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (onSubmit && e.key === "Enter" && !e.shiftKey && !open) {
        e.preventDefault();
        onSubmit();
      }
      if (e.key === "Escape") setOpen(false);
    },
    onBlur: () => window.setTimeout(() => setOpen(false), 150),
    className: inputClassName,
  };

  return (
    <div className={cn("relative", className)}>
      {multiline ? <textarea {...sharedProps} rows={rows} /> : <input {...sharedProps} type="text" enterKeyHint={onSubmit ? "send" : undefined} />}
      {open && suggestions.length > 0 ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-border bg-popover p-1 shadow-xl">
          {suggestions.map((u) => (
            <button
              key={u.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                pick(u);
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-muted"
            >
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarImage src={u.avatar ?? undefined} />
                <AvatarFallback className="text-[10px]">{u.name.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{u.name}</span>
                <span className="block truncate text-xs text-muted-foreground">@{u.username}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
