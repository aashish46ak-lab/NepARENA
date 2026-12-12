/**
 * Games hub — quick football mini-games only.
 * (Esports tournament games live on /tournaments with game filter chips.)
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { buildSeoHead } from "@/lib/seo";
import { Input } from "@/components/ui/input";
import { Search, Gamepad2, Target, Trophy, Brain, Footprints, Shuffle, Play, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/games/")({
  head: () => ({
    ...buildSeoHead({
      title: "Mini Games",
      description: "Play free football mini-games on NepARENA, built in Itahari Nepal — penalty shootout, daily quiz, blind ranking and more. No install needed.",
      path: "/games",
    }),
  }),
  component: GamesIndexPage,
});

const MINI_GAMES = [
  {
    to: "/games/penalty" as const,
    title: "Penalty Shootout",
    blurb: "Spot-kick challenge — aim and score",
    how: "5 kicks from the spot. Beat the keeper, chase the perfect five.",
    icon: Footprints,
    emoji: "⚽",
    gradient: "from-emerald-500 via-emerald-700 to-teal-950",
    badge: "Skill",
  },
  {
    to: "/games/higher-lower" as const,
    title: "Higher or Lower",
    blurb: "Guess player ratings",
    how: "Is the next rating higher or lower? Streaks build your score.",
    icon: Shuffle,
    emoji: "📈",
    gradient: "from-sky-500 via-sky-700 to-indigo-950",
    badge: "Quick",
  },
  {
    to: "/games/blind-ranking" as const,
    title: "Blind Ranking",
    blurb: "Rank without seeing names",
    how: "Players drop in mystery order — slot each into your top 5 blind.",
    icon: Target,
    emoji: "🎯",
    gradient: "from-violet-500 via-purple-700 to-indigo-950",
    badge: "Puzzle",
  },
  {
    to: "/games/daily-quiz" as const,
    title: "Daily Quiz",
    blurb: "Football knowledge check",
    how: "Fresh questions every day — test your football IQ.",
    icon: Brain,
    emoji: "🧠",
    gradient: "from-amber-500 via-orange-600 to-red-900",
    badge: "Daily",
  },
  {
    to: "/games/guess-club" as const,
    title: "Guess the Club",
    blurb: "Badge recognition challenge",
    how: "See a badge, name the club. How many can you get?",
    icon: Trophy,
    emoji: "🏆",
    gradient: "from-rose-500 via-rose-700 to-red-950",
    badge: "Fans",
  },
  {
    to: "/vote/goat" as const,
    title: "GOAT Vote",
    blurb: "Pick the greatest of all time",
    how: "Vote in head-to-head GOAT matchups and climb the bracket.",
    icon: Gamepad2,
    emoji: "🐐",
    gradient: "from-fuchsia-500 via-purple-700 to-indigo-950",
    badge: "Vote",
  },
];

function GamesIndexPage() {
  const [q, setQ] = useState("");

  const list = useMemo(() => {
    if (!q.trim()) return MINI_GAMES;
    const s = q.trim().toLowerCase();
    return MINI_GAMES.filter(
      (g) =>
        g.title.toLowerCase().includes(s) ||
        g.blurb.toLowerCase().includes(s) ||
        g.how.toLowerCase().includes(s) ||
        g.badge.toLowerCase().includes(s),
    );
  }, [q]);

  return (
    <PageShell force="platform" hideChrome>
      <div className="mx-auto w-full max-w-md px-3 pb-28 pt-4 sm:max-w-2xl sm:px-4 md:max-w-4xl lg:max-w-5xl lg:px-6">
        <div className="mb-4 flex flex-col gap-1 sm:mb-5">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            <Zap className="h-5 w-5 text-amber-500" />
            Quick Games
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Pick up and play — no install, no sign-up needed.{" "}
            <Link to="/tournaments" className="font-semibold text-sky-600 hover:underline dark:text-sky-400">
              Looking for esports tournaments?
            </Link>
          </p>
        </div>

        <div className="relative mb-5">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search quick games…"
            className="h-11 rounded-full border-border bg-muted pl-10 transition focus-visible:ring-sky-500/40"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          {list.map((g) => {
            const Icon = g.icon;
            return (
              <Link
                key={g.to}
                to={g.to}
                className={cn(
                  "group relative flex flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-sm transition duration-200",
                  "hover:-translate-y-1 hover:shadow-xl active:scale-[0.98]",
                )}
              >
                {/* Photo-style preview banner */}
                <div className={cn("relative flex aspect-[4/3] flex-col items-center justify-center gap-2 overflow-hidden bg-gradient-to-br p-4 sm:aspect-[16/10]", g.gradient)}>
                  <span aria-hidden className="absolute -bottom-6 -right-2 rotate-12 select-none text-[110px] leading-none opacity-25">
                    {g.emoji}
                  </span>
                  <span aria-hidden className="absolute -left-8 -top-10 h-28 w-28 rounded-full bg-white/10" />
                  <span aria-hidden className="absolute bottom-4 left-6 h-10 w-10 rounded-full bg-white/10" />
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                    {g.badge}
                  </span>
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15 shadow-inner ring-1 ring-white/35 backdrop-blur-sm transition group-hover:scale-110 sm:h-16 sm:w-16">
                    <Icon className="h-7 w-7 text-white drop-shadow sm:h-8 sm:w-8" />
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-black shadow transition lg:opacity-0 lg:group-hover:opacity-100">
                    <Play className="h-3 w-3 fill-current" /> Play now
                  </span>
                </div>
                <div className="border-t border-border bg-card px-3 py-2.5">
                  <p className="text-sm font-semibold leading-snug text-foreground">{g.title}</p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-muted-foreground">{g.blurb}</p>
                  <p className="mt-1 line-clamp-2 hidden text-[11px] leading-snug text-muted-foreground sm:block">{g.how}</p>
                </div>
              </Link>
            );
          })}
        </div>

        {list.length === 0 && (
          <p className="mt-10 text-center text-sm text-muted-foreground">No games match your search.</p>
        )}
      </div>
    </PageShell>
  );
}
