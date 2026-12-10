import { Link } from "@tanstack/react-router";
import { Swords, Users, Gamepad2, MessageCircle } from "lucide-react";

export function FeedEmptySuggestions({ mode = "for_you" }: { mode?: "for_you" | "following" }) {
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-10 text-center">
        <p className="text-base font-semibold text-white">
          {mode === "following" ? "No posts from people you follow yet" : "No posts yet"}
        </p>
        <p className="mt-1 text-sm text-neutral-500">
          {mode === "following"
            ? "Follow organizers and players — their posts will show here."
            : "When the community posts, they will appear in this feed."}
        </p>
      </div>
      <p className="px-1 text-xs font-semibold uppercase tracking-wider text-neutral-500">Jump in</p>
      <div className="grid grid-cols-2 gap-2">
        <Link
          to="/organizers"
          className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-sky-400/30 hover:bg-sky-500/10"
        >
          <Users className="h-4 w-4 text-violet-300" />
          <span className="text-xs font-semibold text-white">Organizers</span>
          <span className="text-[10px] text-neutral-500">Follow communities</span>
        </Link>
        <Link
          to="/tournaments"
          className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-sky-400/30 hover:bg-sky-500/10"
        >
          <Swords className="h-4 w-4 text-sky-400" />
          <span className="text-xs font-semibold text-white">Tournaments</span>
          <span className="text-[10px] text-neutral-500">Compete & climb</span>
        </Link>
        <Link
          to="/games"
          className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-sky-400/30 hover:bg-sky-500/10"
        >
          <Gamepad2 className="h-4 w-4 text-emerald-300" />
          <span className="text-xs font-semibold text-white">Games</span>
          <span className="text-[10px] text-neutral-500">Daily challenges</span>
        </Link>
        <Link
          to="/messages"
          className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-sky-400/30 hover:bg-sky-500/10"
        >
          <MessageCircle className="h-4 w-4 text-amber-300" />
          <span className="text-xs font-semibold text-white">Messages</span>
          <span className="text-[10px] text-neutral-500">Chat with players</span>
        </Link>
      </div>
    </div>
  );
}
