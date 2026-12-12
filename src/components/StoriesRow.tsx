import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import {
  listActiveStories,
  createStory,
  markStoryViewed,
  type StoryGroup,
} from "@/lib/stories";
import { uploadPublicImage } from "@/lib/upload";
import { MentionInput, notifyMentionsInText } from "@/components/MentionInput";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Loader2, Plus, X, ImagePlus } from "lucide-react";
import { toast } from "sonner";

const BGS = ["#0ea5e9", "#8b5cf6", "#ef4444", "#10b981", "#f59e0b", "#0a0a0a"];
const TEXT_COLORS = ["#ffffff", "#111827", "#fbbf24", "#fda4af", "#7dd3fc"];
const FONT_SIZES = { sm: "18px", md: "24px", lg: "36px" } as const;
type StoryFontSize = keyof typeof FONT_SIZES;

/** Story text style is encoded in body (no extra DB column needed):
 *  `__st:<size>:<hex6>__<text>` — parsed back at view time. */
function encodeStoryBody(text: string, size: StoryFontSize, colorHex: string): string {
  const clean = text.trim();
  if (!clean) return clean;
  return `__st:${size}:${colorHex.replace("#", "").toLowerCase()}__${clean}`;
}

function parseStoryBody(body: string | null | undefined): { text: string; fontSize: string; color: string } {
  const fallback = { text: body ?? "", fontSize: FONT_SIZES.md, color: "#ffffff" };
  if (!body) return fallback;
  const m = body.match(/^__st:(sm|md|lg):([0-9a-f]{6})__([\s\S]*)$/i);
  if (!m) return fallback;
  return { text: m[3] ?? "", fontSize: FONT_SIZES[m[1] as StoryFontSize] ?? FONT_SIZES.md, color: `#${m[2]}` };
}

/** Horizontal stories strip + viewer — in-app, no external apps needed */
export function StoriesRow({ className }: { className?: string }) {
  const { user, profile } = useAuth();
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState<{ group: StoryGroup; index: number } | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [textDraft, setTextDraft] = useState("");
  const [bg, setBg] = useState("#0ea5e9");
  const [busy, setBusy] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<StoryFontSize>("md");
  const [textColor, setTextColor] = useState("#ffffff");

  const reload = useCallback(async () => {
    if (!user?.id) {
      setGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setGroups(await listActiveStories(user.id));
    } catch (e) {
      console.warn("stories", e);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!viewer || !user) return;
    const s = viewer.group.stories[viewer.index];
    if (s && !s.seen) {
      void markStoryViewed(s.id, user.id);
    }
    const t = window.setTimeout(() => {
      if (viewer.index + 1 < viewer.group.stories.length) {
        setViewer({ group: viewer.group, index: viewer.index + 1 });
      } else {
        setViewer(null);
      }
    }, 5000);
    return () => window.clearTimeout(t);
  }, [viewer?.group.user_id, viewer?.index, user?.id]);

  const submitText = async () => {
    if (!user || !textDraft.trim()) return;
    setBusy(true);
    const res = await createStory({
      userId: user.id,
      mediaType: "text",
      body: encodeStoryBody(textDraft.trim().slice(0, 120), fontSize, textColor),
      bgColor: bg,
    });
    setBusy(false);
    if (res.error) toast.error(res.error);
    else {
      toast.success("Story posted");
      void notifyMentionsInText(textDraft, {
        actorId: user.id,
        actorName: profile?.full_name || profile?.username || null,
        link: "/feed",
        contextLabel: "in their story",
      });
      setComposeOpen(false);
      setTextDraft("");
      void reload();
    }
  };

  const clearPhoto = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(null);
    setPhotoPreview(null);
  };

  const shareStory = async () => {
    if (!user || busy) return;
    if (!photoFile) {
      void submitText();
      return;
    }
    setBusy(true);
    try {
      const url = await uploadPublicImage(photoFile, "stories");
      const caption = textDraft.trim()
        ? encodeStoryBody(textDraft.trim().slice(0, 120), fontSize, textColor)
        : null;
      const res = await createStory({
        userId: user.id,
        mediaType: "photo",
        mediaUrl: url,
        body: caption,
      });
      if (res.error) toast.error(res.error);
      else {
        if (textDraft.trim()) {
          void notifyMentionsInText(textDraft, {
            actorId: user.id,
            actorName: profile?.full_name || profile?.username || null,
            link: "/feed",
            contextLabel: "in their story",
          });
        }
        toast.success("Story posted");
        clearPhoto();
        setComposeOpen(false);
        setTextDraft("");
        void reload();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    }
    setBusy(false);
  };

  if (!user) return null;

  const story = viewer?.group.stories[viewer.index];

  return (
    <div className={cn("w-full", className)}>
      <div className="flex gap-3 overflow-x-auto pb-1 pt-1 scrollbar-none">
        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          className="flex w-16 shrink-0 flex-col items-center gap-1"
        >
          <div className="relative">
            <Avatar className="h-14 w-14 ring-2 ring-border">
              <AvatarImage src={profile?.avatar_url ?? undefined} />
              <AvatarFallback>{(profile?.username || "U").slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full bg-sky-500 text-white ring-2 ring-[#0a0a0a]">
              <Plus className="h-3 w-3" />
            </span>
          </div>
          <span className="w-full truncate text-center text-[10px] text-muted-foreground">Your story</span>
        </button>

        {loading && (
          <div className="flex items-center px-2">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}

        {groups
          .filter((g) => g.user_id !== user.id || g.stories.length > 0)
          .map((g) => (
            <button
              key={g.user_id}
              type="button"
              onClick={() => setViewer({ group: g, index: 0 })}
              className="flex w-16 shrink-0 flex-col items-center gap-1"
            >
              <Avatar
                className={cn(
                  "h-14 w-14 ring-2 ring-offset-2 ring-offset-[#0a0a0a]",
                  g.hasUnseen ? "ring-sky-400" : "ring-border",
                )}
              >
                <AvatarImage src={g.avatar ?? undefined} />
                <AvatarFallback>{g.name.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="w-full truncate text-center text-[10px] text-muted-foreground">{g.name}</span>
            </button>
          ))}
      </div>

      {composeOpen && (
        <div className="fixed inset-0 z-[90] flex flex-col bg-background" role="dialog" aria-modal="true" aria-label="Create story">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2.5">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              aria-label="Close story editor"
              className="grid h-10 w-10 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="text-base font-semibold text-foreground">Your story</h3>
            <Button
              type="button"
              size="sm"
              className="rounded-full bg-sky-500 px-4 font-semibold text-white hover:bg-sky-600"
              disabled={busy || (!photoFile && !textDraft.trim())}
              onClick={() => void shareStory()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Share"}
            </Button>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            <div
              className="relative aspect-[9/16] max-h-full w-full max-w-[340px] overflow-hidden rounded-3xl shadow-2xl"
              style={{ background: bg }}
            >
              {photoPreview ? (
                <>
                  <img src={photoPreview} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/55 to-transparent" />
                  {textDraft.trim() ? (
                    <p
                      className="absolute inset-x-0 bottom-10 px-6 text-center font-bold leading-snug drop-shadow-lg"
                      style={{ fontSize: FONT_SIZES[fontSize], color: textColor }}
                    >
                      {textDraft.trim()}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={clearPhoto}
                    className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <p
                  className="absolute inset-0 grid place-items-center px-6 text-center font-bold leading-snug drop-shadow-lg"
                  style={{ fontSize: FONT_SIZES[fontSize], color: textColor }}
                >
                  {textDraft.trim() || "Your text story"}
                </p>
              )}
              <div className="absolute left-3 top-3 flex items-center gap-2">
                <Avatar className="h-8 w-8 ring-2 ring-white/70">
                  <AvatarImage src={profile?.avatar_url ?? undefined} />
                  <AvatarFallback className="text-[10px]">{(profile?.full_name || profile?.username || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="text-xs font-semibold text-white drop-shadow">{profile?.full_name || profile?.username || "You"}</span>
              </div>
            </div>
          </div>

          <div className="shrink-0 space-y-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
            <MentionInput
              value={textDraft}
              onChange={setTextDraft}
              currentUserId={user.id}
              placeholder="Add text… @ to mention"
              maxLength={120}
              autoFocus
              inputClassName="min-h-[48px] w-full rounded-full border border-border bg-muted px-4 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Size</span>
              {([
                ["sm", "text-xs"],
                ["md", "text-base"],
                ["lg", "text-xl"],
              ] as const).map(([size, cls]) => (
                <button
                  key={size}
                  type="button"
                  aria-label={`${size} text`}
                  aria-pressed={fontSize === size}
                  onClick={() => setFontSize(size)}
                  className={cn(
                    "grid h-9 w-9 place-items-center rounded-full font-bold transition",
                    cls,
                    fontSize === size ? "bg-sky-500 text-white" : "bg-muted text-foreground hover:bg-muted/70",
                  )}
                >
                  A
                </button>
              ))}
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              {TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Text color ${c}`}
                  aria-pressed={textColor === c}
                  onClick={() => setTextColor(c)}
                  className={cn("h-7 w-7 rounded-full ring-2 ring-offset-2 ring-offset-background transition", textColor === c ? "ring-sky-500" : "ring-transparent")}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {BGS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Story background ${c}`}
                    onClick={() => setBg(c)}
                    className={cn("h-8 w-8 rounded-full ring-2 ring-offset-2 ring-offset-background transition", bg === c ? "ring-sky-500" : "ring-transparent")}
                    style={{ background: c }}
                  />
                ))}
              </div>
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-border px-4 text-xs font-semibold text-muted-foreground transition hover:bg-muted">
                <ImagePlus className="h-4 w-4" /> Photo story
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (photoPreview) URL.revokeObjectURL(photoPreview);
                      setPhotoFile(f);
                      setPhotoPreview(URL.createObjectURL(f));
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {viewer && story && (
        <div
          className="fixed inset-0 z-[100] flex flex-col bg-background"
          onClick={() => {
            if (viewer.index + 1 < viewer.group.stories.length) {
              setViewer({ group: viewer.group, index: viewer.index + 1 });
            } else setViewer(null);
          }}
        >
          <div className="flex gap-1 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            {viewer.group.stories.map((_, i) => (
              <div key={i} className="h-0.5 flex-1 overflow-hidden rounded-full bg-foreground/25">
                <div
                  className={cn("h-full bg-foreground transition-all", i < viewer.index ? "w-full" : i === viewer.index ? "w-full animate-pulse" : "w-0")}
                />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 px-3 py-2">
            <Avatar className="h-8 w-8">
              <AvatarImage src={viewer.group.avatar ?? undefined} />
              <AvatarFallback>{viewer.group.name.slice(0, 2)}</AvatarFallback>
            </Avatar>
            <span className="text-sm font-semibold text-foreground">{viewer.group.name}</span>
            <button type="button" className="ml-auto text-foreground" onClick={(e) => { e.stopPropagation(); setViewer(null); }}>
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center p-4">
            {story.media_type === "photo" && story.media_url ? (
              <div className="relative max-h-full">
                <img src={story.media_url} alt="" className="max-h-full max-w-full object-contain" />
                {parseStoryBody(story.body).text ? (
                  <p
                    className="absolute inset-x-0 bottom-8 px-6 text-center font-bold leading-snug drop-shadow-lg"
                    style={{
                      fontSize: parseStoryBody(story.body).fontSize,
                      color: parseStoryBody(story.body).color,
                    }}
                  >
                    {parseStoryBody(story.body).text}
                  </p>
                ) : null}
              </div>
            ) : (
              <div
                className="flex min-h-[40vh] w-full max-w-sm items-center justify-center rounded-2xl p-6 text-center font-semibold"
                style={{
                  background: story.bg_color || "#0ea5e9",
                  fontSize: parseStoryBody(story.body).fontSize,
                  color: parseStoryBody(story.body).color,
                }}
              >
                {parseStoryBody(story.body).text}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
