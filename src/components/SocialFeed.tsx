import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/lib/supabase";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Heart, Newspaper, BadgeCheck, MessageCircle, Trash2, Shield, Share2, ChevronLeft, ChevronRight, Trophy, Send, ImagePlus, MoreHorizontal, Pencil, Link2, Eye } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreatePostModal } from "@/components/CreatePostModal";
import { SharePostModal } from "@/components/SharePostModal";
import { MentionInput, notifyMentionsInText } from "@/components/MentionInput";
import { FeedSkeleton } from "@/components/PageSkeletons";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { FeedEmptySuggestions } from "@/components/FeedEmptySuggestions";
import { HomeInfoGrid } from "@/components/HomeInfoGrid";
import { isSuperAdminEmail } from "@/lib/organizers";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { handleError } from "@/lib/security";

export type FeedComment = {
  id: string;
  user_id: string;
  body: string;
  created_at: string;
  author_name: string;
  author_avatar: string | null;
};

export type FeedPost = {
  id: string;
  author_id: string;
  body: string | null;
  image_url: string | null;
  image_urls?: string[] | null;
  pinned: boolean;
  created_at: string;
  author_name?: string;
  author_avatar?: string | null;
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
  author_verified?: boolean;
  tournament_id?: string | null;
  tournament_name?: string | null;
};

const PAGE = 15;

function timeAgo(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) return "now";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function SocialFeed({
  authorId,
  mode = "for_you",
  hideComposer,
  organizerId,
  organizerMeta,
  filterQuery,
  emptyLabel,
  onPostsChange,
}: {
  authorId?: string;
  mode?: "for_you" | "following";
  hideComposer?: boolean;
  forceComposer?: boolean;
  onComposerClose?: () => void;
  onPosted?: () => void;
  organizerId?: string | null;
  organizerMeta?: { name: string; logo_url?: string | null; slug?: string | null } | null;
  focusPostId?: string;
  filterQuery?: string;
  emptyLabel?: string;
  onPostsChange?: (count: number) => void;
}) {
  const { user, isOwner, profile } = useAuth();
  const isPlatformAdmin = isSuperAdminEmail(user?.email) || !!isOwner;
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [carouselIdx, setCarouselIdx] = useState<Record<string, number>>({});
  const [heartAnimId, setHeartAnimId] = useState<string | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  const [sharePost, setSharePost] = useState<FeedPost | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({});
  const [loadingComments, setLoadingComments] = useState<Set<string>>(new Set());

  useEffect(() => {
    onPostsChange?.(posts.length);
  }, [posts.length, onPostsChange]);

  const load = useCallback(
    async (reset = false) => {
      setLoading(true);
      let followingIds: string[] = [];
      if (mode === "following" && user && !authorId) {
        const { data: fl } = await supabase.from("user_follows").select("following_id").eq("follower_id", user.id);
        followingIds = (fl ?? []).map((r) => r.following_id as string);
        if (!followingIds.length) {
          setPosts([]);
          setMore(false);
          setLoading(false);
          return;
        }
      }
      // Prefer richer select; fall back if columns missing
      let rows: any[] = [];
      {
        let q = supabase
          .from("posts")
          .select("id, author_id, body, image_url, image_urls, pinned, created_at, organizer_id, tournament_id")
          .order("pinned", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(PAGE);
        if (authorId) q = q.eq("author_id", authorId);
        if (organizerId) q = q.eq("organizer_id", organizerId);
        if (mode === "following" && followingIds.length) q = q.in("author_id", followingIds);
        if (!reset && cursor) q = q.lt("created_at", cursor);
        const { data, error } = await q;
        if (error && /image_urls|column/i.test(error.message)) {
          let q2 = supabase
            .from("posts")
            .select("id, author_id, body, image_url, pinned, created_at, organizer_id")
            .order("created_at", { ascending: false })
            .limit(PAGE);
          if (authorId) q2 = q2.eq("author_id", authorId);
          if (organizerId) q2 = q2.eq("organizer_id", organizerId);
          if (mode === "following" && followingIds.length) q2 = q2.in("author_id", followingIds);
          if (!reset && cursor) q2 = q2.lt("created_at", cursor);
          const r2 = await q2;
          rows = (r2.data ?? []) as any[];
        } else if (error) {
          console.warn(error.message);
          setLoading(false);
          return;
        } else {
          rows = (data ?? []) as any[];
        }
      }
      rows = rows.filter(
        (r) => !String(r.body ?? "").trim().toLowerCase().startsWith("[gallery]"),
      );
      const authorIds = [...new Set(rows.map((r) => r.author_id as string))];
      const { data: profiles } = authorIds.length
        ? await supabase.from("profiles").select("id, username, full_name, avatar_url, is_verified").in("id", authorIds)
        : { data: [] as any[] };
      const pmap = new Map(((profiles ?? []) as any[]).map((p) => [p.id, p]));
      const tourIds = [...new Set(rows.map((r) => r.tournament_id as string).filter(Boolean))];
      const tmap = new Map<string, string>();
      if (tourIds.length) {
        const { data: tours } = await supabase.from("tournaments").select("id, name").in("id", tourIds);
        for (const t of (tours ?? []) as { id: string; name: string }[]) tmap.set(t.id, t.name);
      }
      const ids = rows.map((r) => r.id as string);
      const likeCounts: Record<string, number> = {};
      const commentCounts: Record<string, number> = {};
      const myLikes = new Set<string>();
      if (ids.length) {
        const { data: likes } = await supabase.from("post_likes").select("post_id, user_id").in("post_id", ids);
        for (const l of likes ?? []) {
          likeCounts[l.post_id] = (likeCounts[l.post_id] ?? 0) + 1;
          if (user && l.user_id === user.id) myLikes.add(l.post_id);
        }
        const { data: comments } = await supabase.from("post_comments").select("post_id").in("post_id", ids);
        for (const c of (comments ?? []) as { post_id: string }[]) {
          commentCounts[c.post_id] = (commentCounts[c.post_id] ?? 0) + 1;
        }
      }
      const mapped: FeedPost[] = rows.map((r) => {
        const p = pmap.get(r.author_id);
        return {
          id: r.id,
          author_id: r.author_id,
          body: r.body,
          image_url: r.image_url,
          image_urls: r.image_urls,
          pinned: !!r.pinned,
          created_at: r.created_at,
          author_name: p?.full_name || p?.username || "User",
          author_avatar: p?.avatar_url ?? null,
          like_count: likeCounts[r.id] ?? 0,
          comment_count: commentCounts[r.id] ?? 0,
          liked_by_me: myLikes.has(r.id),
          author_verified: !!p?.is_verified,
          tournament_id: (r.tournament_id as string | null) ?? null,
          tournament_name: r.tournament_id ? (tmap.get(r.tournament_id as string) ?? null) : null,
        };
      });
      setPosts((prev) => (reset ? mapped : [...prev, ...mapped]));
      setMore(rows.length >= PAGE);
      if (rows.length) setCursor(rows[rows.length - 1].created_at);
      setLoading(false);
    },
    [authorId, cursor, user, mode, organizerId],
  );

  useEffect(() => {
    setCursor(null);
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorId, user?.id, mode, organizerId]);

  const toggleLike = async (p: FeedPost) => {
    if (!user) {
      toast.message("Sign in to like");
      return;
    }
    if (!p.liked_by_me) {
      setHeartAnimId(p.id);
      window.setTimeout(() => setHeartAnimId((cur) => (cur === p.id ? null : cur)), 350);
    }
    if (p.liked_by_me) {
      await supabase.from("post_likes").delete().eq("post_id", p.id).eq("user_id", user.id);
      setPosts((prev) =>
        prev.map((x) => (x.id === p.id ? { ...x, liked_by_me: false, like_count: Math.max(0, x.like_count - 1) } : x)),
      );
    } else {
      await supabase.from("post_likes").insert({ post_id: p.id, user_id: user.id });
      setPosts((prev) =>
        prev.map((x) => (x.id === p.id ? { ...x, liked_by_me: true, like_count: x.like_count + 1 } : x)),
      );
    }
  };

  const deletePost = async (p: FeedPost) => {
    if (!user) return;
    const isPostOwner = p.author_id === user.id;
    if (!isPostOwner && !isPlatformAdmin) {
      toast.error("Not allowed");
      return;
    }
    const msg =
      isPlatformAdmin && !isPostOwner
        ? "Delete this post as platform admin?"
        : "Delete your post?";
    if (!confirm(msg)) return;
    setDeletingId(p.id);
    try {
      // FK CASCADE removes likes/comments — do not delete them first (RLS blocks others' rows)
      let { error } = await supabase.from("posts").delete().eq("id", p.id);
      if (error && isPlatformAdmin) {
        // Try RPC if present
        const rpc = await supabase.rpc("admin_delete_post", { p_post_id: p.id });
        error = rpc.error;
      }
      if (error) {
        // Soft-hide fallback for owner
        if (isPostOwner) {
          const { error: upErr } = await supabase
            .from("posts")
            .update({ body: "[deleted]", image_url: null, image_urls: [] } as never)
            .eq("id", p.id)
            .eq("author_id", user.id);
          if (!upErr) {
            setPosts((prev) => prev.filter((x) => x.id !== p.id));
            toast.success("Post removed");
            return;
          }
        }
        toast.error(handleError(error, "SocialFeed.deletePost"));
        return;
      }
      setPosts((prev) => prev.filter((x) => x.id !== p.id));
      toast.success(isPlatformAdmin && !isPostOwner ? "Post removed by admin" : "Post deleted");
    } finally {
      setDeletingId(null);
    }
  };

  const loadComments = async (postId: string) => {
    setLoadingComments((prev) => new Set(prev).add(postId));
    try {
      const { data } = await supabase
        .from("post_comments")
        .select("id, user_id, body, created_at")
        .eq("post_id", postId)
        .order("created_at", { ascending: true })
        .limit(50);
      const rows = (data ?? []) as { id: string; user_id: string; body: string; created_at: string }[];
      const ids = [...new Set(rows.map((r) => r.user_id))];
      const { data: profs } = ids.length
        ? await supabase.from("profiles").select("id, username, full_name, avatar_url").in("id", ids)
        : { data: [] as { id: string; username: string | null; full_name: string | null; avatar_url: string | null }[] };
      const pmap2 = new Map(((profs ?? []) as { id: string; username: string | null; full_name: string | null; avatar_url: string | null }[]).map((p) => [p.id, p]));
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: rows.map((r) => ({
          ...r,
          author_name: pmap2.get(r.user_id)?.full_name || pmap2.get(r.user_id)?.username || "User",
          author_avatar: pmap2.get(r.user_id)?.avatar_url ?? null,
        })),
      }));
    } finally {
      setLoadingComments((prev) => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
    }
  };

  const toggleComments = (postId: string) => {
    setExpandedComments((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
    if (!expandedComments.has(postId) && !commentsByPost[postId]) void loadComments(postId);
  };

  const submitComment = async (postId: string) => {
    const text = (commentDrafts[postId] ?? "").trim();
    if (!user || !text) return;
    const { data, error } = await supabase
      .from("post_comments")
      .insert({ post_id: postId, user_id: user.id, body: text })
      .select("id, post_id, user_id, body, created_at")
      .single();
    if (error) {
      toast.error(handleError(error, "SocialFeed.submitComment"));
      return;
    }
    const row = data as { id: string; user_id: string; body: string; created_at: string };
    setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
    setCommentsByPost((prev) => ({
      ...prev,
      [postId]: [
        ...(prev[postId] ?? []),
        {
          ...row,
          author_name: profile?.full_name || profile?.username || "You",
          author_avatar: profile?.avatar_url ?? null,
        },
      ],
    }));
    setPosts((prev) => prev.map((x) => (x.id === postId ? { ...x, comment_count: x.comment_count + 1 } : x)));
    void notifyMentionsInText(text, {
      actorId: user.id,
      actorName: profile?.full_name || profile?.username || null,
      link: `/posts/${postId}`,
      contextLabel: "in a comment",
    });
  };

  const saveEditPost = async (postId: string) => {
    const text = editDraft.trim();
    if (!text) return toast.error("Post text cannot be empty");
    const { error } = await supabase.from("posts").update({ body: text }).eq("id", postId);
    if (error) {
      toast.error(handleError(error, "SocialFeed.saveEditPost"));
      return;
    }
    setPosts((prev) => prev.map((x) => (x.id === postId ? { ...x, body: text } : x)));
    setEditingPostId(null);
    toast.success("Post updated");
  };

  const q = (filterQuery ?? "").trim().toLowerCase();
  const filteredPosts = !q
    ? posts
    : posts.filter(
        (p) => (p.body ?? "").toLowerCase().includes(q) || (p.author_name ?? "").toLowerCase().includes(q),
      );

  return (
    <div className="space-y-4">
      {user && !authorId && !hideComposer ? (
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm">
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarImage src={profile?.avatar_url ?? undefined} />
            <AvatarFallback>{(profile?.full_name || profile?.username || user.email || "?").slice(0, 1).toUpperCase()}</AvatarFallback>
          </Avatar>
          <button
            type="button"
            onClick={() => setPostOpen(true)}
            className="min-h-[44px] flex-1 rounded-full bg-muted px-4 text-left text-sm text-muted-foreground transition hover:bg-muted/70"
          >
            What&apos;s on your mind?
          </button>
          <Button type="button" size="sm" variant="ghost" className="shrink-0 gap-1.5 text-emerald-600 dark:text-emerald-400" onClick={() => setPostOpen(true)}>
            <ImagePlus className="h-4 w-4" />
            <span className="hidden sm:inline">Photo</span>
          </Button>
        </div>
      ) : null}
      {filteredPosts.map((p) => {
        const urls = (p.image_urls?.length ? p.image_urls : p.image_url ? [p.image_url] : []) as string[];
        const canDelete = !!user && (p.author_id === user.id || isPlatformAdmin);
        return (
          <article
            key={p.id}
            className="rounded-2xl border border-border bg-card p-3 transition hover:border-border sm:p-4"
          >
            <div className="flex gap-3">
              <Avatar className="h-9 w-9 sm:h-10 sm:w-10">
                <AvatarImage src={p.author_avatar ?? undefined} />
                <AvatarFallback>{(p.author_name ?? "?").slice(0, 1)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link to="/members/$id" params={{ id: p.author_id }} className="text-sm font-semibold text-foreground hover:underline">
                    {p.author_name}
                  </Link>
                  {p.author_verified && <BadgeCheck className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />}
                  <span className="text-[11px] text-muted-foreground" title={new Date(p.created_at).toLocaleString()}>{timeAgo(p.created_at)}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Post options"
                        className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      {p.author_id === user?.id ? (
                        <DropdownMenuItem
                          onClick={() => {
                            setEditingPostId(p.id);
                            setEditDraft(p.body ?? "");
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" /> Edit post
                        </DropdownMenuItem>
                      ) : null}
                      {canDelete ? (
                        <DropdownMenuItem
                          className="text-rose-600 focus:text-rose-600 dark:text-rose-400 dark:focus:text-rose-400"
                          disabled={deletingId === p.id}
                          onClick={() => void deletePost(p)}
                        >
                          {isPlatformAdmin && p.author_id !== user?.id ? (
                            <Shield className="mr-2 h-4 w-4" />
                          ) : (
                            <Trash2 className="mr-2 h-4 w-4" />
                          )}
                          {deletingId === p.id ? "Deleting…" : isPlatformAdmin && p.author_id !== user?.id ? "Remove post" : "Delete post"}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        onClick={() => {
                          void (async () => {
                            try {
                              await navigator.clipboard.writeText(`${window.location.origin}/posts/${p.id}`);
                              toast.success("Link copied");
                            } catch {
                              toast.message(`${window.location.origin}/posts/${p.id}`);
                            }
                          })();
                        }}
                      >
                        <Link2 className="mr-2 h-4 w-4" /> Copy link
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to="/posts/$id" params={{ id: p.id }}>
                          <Eye className="mr-2 h-4 w-4" /> View post
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {p.tournament_id && p.tournament_name ? (
                  <Link
                    to="/tournaments/$id"
                    params={{ id: p.tournament_id }}
                    className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                  >
                    <Trophy className="h-3 w-3 shrink-0" />
                    <span className="truncate">{p.tournament_name}</span>
                  </Link>
                ) : null}
                {editingPostId === p.id ? (
                  <form
                    className="mt-2 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveEditPost(p.id);
                    }}
                  >
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                      maxLength={2000}
                      autoFocus
                      aria-label="Edit post text"
                      className="min-h-[72px] w-full resize-none rounded-2xl border border-border bg-muted px-3.5 py-2.5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                    />
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditingPostId(null)}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={!editDraft.trim()} className="rounded-full bg-sky-500 px-4 text-white hover:bg-sky-600">
                        Save changes
                      </Button>
                    </div>
                  </form>
                ) : p.body && p.body !== "[deleted]" ? (
                  <div className="mt-1.5 text-[15px] leading-relaxed text-foreground">
                    <span
                      className={cn(
                        "whitespace-pre-wrap break-words",
                        !expandedIds.has(p.id) && p.body.length > 180 && "line-clamp-3",
                      )}
                    >
                      <Link to="/members/$id" params={{ id: p.author_id }} className="mr-1.5 font-semibold hover:underline">
                        {p.author_name}
                      </Link>
                      {p.body}
                    </span>
                    {p.body.length > 180 && (
                      <button
                        type="button"
                        className="ml-1.5 font-medium text-sky-600 hover:underline dark:text-sky-400"
                        onClick={() =>
                          setExpandedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(p.id)) next.delete(p.id);
                            else next.add(p.id);
                            return next;
                          })
                        }
                      >
                        {expandedIds.has(p.id) ? "less" : "more"}
                      </button>
                    )}
                  </div>
                ) : null}
                {urls.length === 1 && (
                  <button type="button" className="mt-2 block w-full overflow-hidden rounded-xl bg-muted" onClick={() => setLightbox(urls[0]!)}>
                    <img src={urls[0]} alt="" className="aspect-[4/5] max-h-[520px] w-full object-cover" />
                  </button>
                )}
                {urls.length > 1 && (
                  <div className="relative mt-2 overflow-hidden rounded-xl bg-muted">
                    <button type="button" className="block w-full" onClick={() => setLightbox(urls[carouselIdx[p.id] ?? 0]!)}>
                      <img
                        src={urls[carouselIdx[p.id] ?? 0]}
                        alt=""
                        className="aspect-[4/5] max-h-[520px] w-full object-cover"
                      />
                    </button>
                    <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {(carouselIdx[p.id] ?? 0) + 1}/{urls.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Previous image"
                      className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
                      onClick={() =>
                        setCarouselIdx((prev) => ({
                          ...prev,
                          [p.id]: ((prev[p.id] ?? 0) - 1 + urls.length) % urls.length,
                        }))
                      }
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next image"
                      className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
                      onClick={() =>
                        setCarouselIdx((prev) => ({
                          ...prev,
                          [p.id]: ((prev[p.id] ?? 0) + 1) % urls.length,
                        }))
                      }
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1">
                      {urls.map((_, i) => (
                        <span
                          key={i}
                          className={cn("h-1.5 w-1.5 rounded-full", (carouselIdx[p.id] ?? 0) === i ? "bg-white" : "bg-white/50")}
                        />
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-2.5 flex items-center justify-between px-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-sky-500 text-white">
                      <Heart className="h-3 w-3 fill-current" />
                    </span>
                    {p.like_count ? <span>{p.like_count}</span> : null}
                  </span>
                  <button type="button" className="hover:underline" onClick={() => toggleComments(p.id)}>
                    {p.comment_count} comment{p.comment_count === 1 ? "" : "s"}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center gap-1 border-t border-border pt-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleLike(p);
                    }}
                    className={cn(
                      "inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold transition hover:bg-muted",
                      p.liked_by_me ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground",
                    )}
                  >
                    <Heart
                      className={cn(
                        "h-4 w-4 transition-transform",
                        p.liked_by_me && "fill-current",
                        heartAnimId === p.id && "heart-pop",
                      )}
                    />
                    Like
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleComments(p.id)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-muted-foreground transition hover:bg-muted"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Comment
                  </button>
                  <button
                    type="button"
                    aria-label="Share post"
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    onClick={() => setSharePost(p)}
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share
                  </button>
{null}
                </div>
                {expandedComments.has(p.id) ? (
                  <div className="mt-2 space-y-2.5 border-t border-border/60 pt-2.5">
                    {loadingComments.has(p.id) ? (
                      <p className="text-xs text-muted-foreground">Loading comments…</p>
                    ) : null}
                    {(commentsByPost[p.id] ?? []).map((c) => (
                      <div key={c.id} className="flex items-start gap-2">
                        <Avatar className="h-7 w-7 shrink-0">
                          <AvatarImage src={c.author_avatar ?? undefined} />
                          <AvatarFallback className="text-[9px]">{c.author_name.slice(0, 1).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 rounded-2xl rounded-bl-md bg-muted px-2.5 py-1.5">
                          <Link to="/members/$id" params={{ id: c.user_id }} className="text-xs font-semibold hover:underline">
                            {c.author_name}
                          </Link>
                          <p className="whitespace-pre-wrap break-words text-[13px] leading-snug">{c.body}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">{timeAgo(c.created_at)}</p>
                        </div>
                      </div>
                    ))}
                    {(commentsByPost[p.id] ?? []).length === 0 && !loadingComments.has(p.id) ? (
                      <p className="text-xs text-muted-foreground">No comments yet. Be the first to comment.</p>
                    ) : null}
                  </div>
                ) : null}
                {user ? (
                  <form
                    className="mt-2.5 flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitComment(p.id);
                    }}
                  >
                    <Avatar className="h-7 w-7 shrink-0">
                      <AvatarImage src={profile?.avatar_url ?? undefined} />
                      <AvatarFallback className="text-[9px]">
                        {(profile?.full_name || profile?.username || "?").slice(0, 1).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <MentionInput
                      value={commentDrafts[p.id] ?? ""}
                      onChange={(v) => setCommentDrafts((prev) => ({ ...prev, [p.id]: v }))}
                      currentUserId={user.id}
                      placeholder="Write a comment…"
                      onSubmit={() => void submitComment(p.id)}
                      className="min-w-0 flex-1"
                      inputClassName="min-h-[40px] w-full rounded-full bg-muted px-3.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                    />
                    <Button
                      type="submit"
                      size="icon"
                      variant="ghost"
                      disabled={!(commentDrafts[p.id] ?? "").trim()}
                      className="h-9 w-9 shrink-0 rounded-full text-sky-600 dark:text-sky-400"
                      aria-label="Post comment"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </form>
                ) : (
                  <Link to="/auth" className="mt-2 inline-block text-xs font-medium text-sky-600 hover:underline dark:text-sky-400">
                    Sign in to comment
                  </Link>
                )}
              </div>
            </div>
          </article>
        );
      })}
      {loading && <FeedSkeleton count={3} />}
      {!loading && filteredPosts.length === 0 && (
        authorId || organizerId ? (
          <div className="space-y-3">
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-10 text-center">
              <Newspaper className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium text-muted-foreground">
                {emptyLabel || (organizerMeta?.name ? `${organizerMeta.name} is yet to post` : "No posts yet")}
              </p>
            </div>
            {authorId && !organizerId && <HomeInfoGrid />}
          </div>
        ) : (
          <FeedEmptySuggestions mode={mode} />
        )
      )}
      {more && !loading && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" className="border-border" onClick={() => void load(false)}>
            Load more
          </Button>
        </div>
      )}
      <PhotoLightbox src={lightbox} open={!!lightbox} onClose={() => setLightbox(null)} />
      <CreatePostModal open={postOpen} onOpenChange={setPostOpen} onPosted={() => void load(true)} />
      <SharePostModal post={sharePost} onClose={() => setSharePost(null)} />
    </div>
  );
}
