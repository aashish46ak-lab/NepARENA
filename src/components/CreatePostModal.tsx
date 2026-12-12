/**
 * Create post — resilient insert (works even if optional columns missing).
 */
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";
import { uploadPublicImage } from "@/lib/upload";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MentionInput, notifyMentionsInText } from "@/components/MentionInput";
import { ImagePlus, Loader2, Send, Video, X } from "lucide-react";
import { toast } from "sonner";
import { assertCleanText } from "@/lib/profanity";
import { listOrganizerMemberships } from "@/lib/organizers";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPosted?: () => void;
};

export function CreatePostModal({ open, onOpenChange, onPosted }: Props) {
  const { user, profile } = useAuth();
  const [body, setBody] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [video, setVideo] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [tagOrgId, setTagOrgId] = useState("");
  const [tours, setTours] = useState<{ id: string; name: string }[]>([]);
  const [tagTournamentId, setTagTournamentId] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    void listOrganizerMemberships(user.id).then((rows) => {
      if (cancelled) return;
      const seen = new Set<string>();
      const list: { id: string; name: string }[] = [];
      for (const r of rows) {
        if (r.organizer && !seen.has(r.organizer.id)) {
          seen.add(r.organizer.id);
          list.push({ id: r.organizer.id, name: r.organizer.name });
        }
      }
      setOrgs(list);
    });
    void supabase
      .from("tournaments")
      .select("id, name")
      .eq("is_published", true)
      .order("starts_at", { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (!cancelled) setTours((data ?? []) as { id: string; name: string }[]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  const reset = () => {
    setTagOrgId("");
    setTagTournamentId("");
    setBody("");
    setImages([]);
    previews.forEach((u) => URL.revokeObjectURL(u));
    setPreviews([]);
    if (videoPreview) URL.revokeObjectURL(videoPreview);
    setVideo(null);
    setVideoPreview(null);
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const createPost = async () => {
    if (!user || posting || (!body.trim() && !images.length && !video)) return;
    if (body.trim()) {
      const clean = assertCleanText(body);
      if (!clean.ok) {
        toast.error(clean.error);
        return;
      }
    }
    setPosting(true);
    try {
      const urls: string[] = [];
      for (const f of images) {
        try {
          urls.push(await uploadPublicImage(f, "posts"));
        } catch (upErr) {
          throw new Error(
            upErr instanceof Error
              ? `Image upload failed: ${upErr.message}`
              : "Image upload failed",
          );
        }
      }
      let videoUrl: string | null = null;
      if (video) {
        try {
          videoUrl = await uploadPublicImage(video, "posts");
        } catch (upErr) {
          throw new Error(
            upErr instanceof Error
              ? `Video upload failed: ${upErr.message}`
              : "Video upload failed",
          );
        }
      }

      // Prefer full payload; fall back if columns missing in DB
      const attempts: Record<string, unknown>[] = [
        {
          author_id: user.id,
          body: body.trim() || null,
          image_url: urls[0] ?? null,
          image_urls: urls.length ? urls : [],
          ...(tagOrgId ? { organizer_id: tagOrgId } : {}),
          ...(tagTournamentId ? { tournament_id: tagTournamentId } : {}),
          ...(videoUrl ? { video_url: videoUrl } : {}),
        },
        {
          author_id: user.id,
          body: body.trim() || null,
          image_url: urls[0] ?? videoUrl ?? null,
          image_urls: urls.length ? urls : [],
        },
        {
          author_id: user.id,
          body: body.trim() || (videoUrl ? "🎥 Video" : null),
          image_url: urls[0] ?? videoUrl ?? null,
        },
      ];

      let lastError: Error | null = null;
      for (const row of attempts) {
        const { data: inserted, error } = await supabase.from("posts").insert(row).select("id").single();
        if (!error) {
          toast.success("Posted");
          const postId = (inserted as { id?: string } | null)?.id;
          if (postId) {
            void notifyMentionsInText(body, {
              actorId: user.id,
              actorName: profile?.full_name || profile?.username || null,
              link: `/posts/${postId}`,
              contextLabel: "in their post",
            });
          }
          onPosted?.();
          close();
          return;
        }
        lastError = new Error(error.message);
        // Column missing → try next leaner payload
        if (!/column|schema|video_url|image_urls/i.test(error.message)) {
          break;
        }
      }
      throw lastError ?? new Error("Could not create post");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to post";
      toast.error(msg);
      console.warn("createPost", e);
    } finally {
      setPosting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
        else onOpenChange(true);
      }}
    >
      <DialogContent
        className={
          "fixed left-1/2 top-0 z-50 w-full max-w-md -translate-x-1/2 translate-y-0 " +
          "max-h-[min(88dvh,640px)] overflow-y-auto rounded-b-3xl border border-border " +
          "border-t-0 bg-card/98 p-0 shadow-2xl backdrop-blur-xl " +
          "data-[state=open]:animate-in data-[state=closed]:animate-out " +
          "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 " +
          "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top " +
          "duration-300 sm:top-3 sm:rounded-3xl sm:border-t [&>button]:hidden"
        }
      >
        <div className="relative flex items-center justify-between border-b border-border px-4 py-3">
          <button
            type="button"
            onClick={close}
            className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
          <DialogTitle className="absolute left-1/2 -translate-x-1/2 text-base font-semibold text-foreground">
            New post
          </DialogTitle>
          <button
            type="button"
            disabled={posting || (!body.trim() && !images.length && !video)}
            onClick={() => void createPost()}
            className="inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-sky-600 transition hover:text-sky-500 disabled:opacity-40 dark:text-sky-400"
          >
            {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Share"}
          </button>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-2.5">
            <Avatar className="h-9 w-9 shrink-0">
              <AvatarImage src={profile?.avatar_url ?? undefined} />
              <AvatarFallback>{(profile?.full_name || profile?.username || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {profile?.full_name || profile?.username || "You"}
              </p>
              <p className="truncate text-xs text-muted-foreground">@{profile?.username || user?.email?.split("@")[0] || "player"}</p>
            </div>
          </div>
          <MentionInput
            multiline
            rows={4}
            value={body}
            onChange={setBody}
            currentUserId={user?.id ?? null}
            placeholder="Write a caption… type @ to mention someone"
            maxLength={2000}
            autoFocus
            inputClassName="min-h-[100px] w-full resize-none rounded-2xl border border-border bg-muted px-3.5 py-3 text-[15px] text-foreground outline-none transition placeholder:text-muted-foreground focus:border-sky-500/40"
          />
          {orgs.length > 0 && (
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tag organizer (optional)
              </span>
              <select
                value={tagOrgId}
                onChange={(e) => setTagOrgId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
              >
                <option value="">No organizer tag</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tours.length > 0 && (
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tag tournament (optional)
              </span>
              <select
                value={tagTournamentId}
                onChange={(e) => setTagTournamentId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
              >
                <option value="">No tournament tag</option>
                {tours.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {previews.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {previews.map((src, i) => (
                <div key={i} className="relative h-24 w-24 overflow-hidden rounded-xl ring-1 ring-border">
                  <img src={src} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      setImages((p) => p.filter((_, j) => j !== i));
                      setPreviews((p) => {
                        const u = p[i];
                        if (u) URL.revokeObjectURL(u);
                        return p.filter((_, j) => j !== i);
                      });
                    }}
                    className="absolute right-1 top-1 rounded-full bg-black/70 p-0.5 text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {videoPreview && (
            <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
              <video src={videoPreview} controls className="max-h-48 w-full bg-muted" playsInline />
              <button
                type="button"
                onClick={() => {
                  if (videoPreview) URL.revokeObjectURL(videoPreview);
                  setVideo(null);
                  setVideoPreview(null);
                }}
                className="absolute right-2 top-2 rounded-full bg-black/70 p-1 text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (!e.target.files?.length) return;
                  const list = Array.from(e.target.files).slice(0, 4 - images.length);
                  setImages((prev) => [...prev, ...list].slice(0, 4));
                  setPreviews((prev) => [...prev, ...list.map((f) => URL.createObjectURL(f))].slice(0, 4));
                }}
              />
              <input
                ref={videoRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 40 * 1024 * 1024) {
                    toast.error("Video max 40MB");
                    return;
                  }
                  if (videoPreview) URL.revokeObjectURL(videoPreview);
                  setVideo(f);
                  setVideoPreview(URL.createObjectURL(f));
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-white/8"
              >
                <ImagePlus className="h-4 w-4 text-sky-600 dark:text-sky-400" /> Photo
              </button>
              <button
                type="button"
                onClick={() => videoRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-white/8"
              >
                <Video className="h-4 w-4 text-violet-600 dark:text-violet-400" /> Video
              </button>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {images.length ? `${images.length} photo${images.length === 1 ? "" : "s"} attached` : video ? "Video attached" : "Add a photo or video below"}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
