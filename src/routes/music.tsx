import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { buildSeoHead } from "@/lib/seo";
import {
  GENRES,
  formatDuration,
  genreStats,
  getGenreTracks,
  youtubeThumb,
  type MusicGenreId,
  type Track,
} from "@/lib/music-catalog";
import { useMusicOptional } from "@/components/GlobalMusicPlayer";
import { cn } from "@/lib/utils";
import { ArrowLeft, Pause, Play, Search, Music2 } from "lucide-react";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/music")({
  head: () => ({
    ...buildSeoHead({
      title: "NepARENA Music",
      description: "Listen to real songs on NepARENA — official YouTube audio",
      path: "/music",
    }),
  }),
  component: MusicPage,
});

function MusicPage() {
  const music = useMusicOptional();
  const [q, setQ] = useState("");
  const [activeGenre, setActiveGenre] = useState<MusicGenreId | null>(null);

  const genres = useMemo(
    () => GENRES.filter((g) => g.id !== "random" || getGenreTracks("random").length > 0),
    [],
  );

  const tracks = useMemo(() => {
    if (!activeGenre) return [] as Track[];
    let list = getGenreTracks(activeGenre);
    if (q.trim()) {
      const s = q.toLowerCase();
      list = list.filter(
        (t) => t.title.toLowerCase().includes(s) || t.artist.toLowerCase().includes(s),
      );
    }
    return list;
  }, [activeGenre, q]);

  const playTrack = (t: Track) => {
    music?.playTrack?.(t);
  };

  return (
    <PageShell force="platform" hideChrome>
      <div className="relative min-h-screen overflow-hidden bg-card">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 top-0 h-80 w-80 rounded-full bg-fuchsia-600/25 blur-[100px]" />
          <div className="absolute -right-20 top-32 h-72 w-72 rounded-full bg-sky-500/20 blur-[90px]" />
          <div className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-violet-600/20 blur-[80px]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.08),transparent_55%)]" />
        </div>

        <header className="sticky top-0 z-40 border-b border-border bg-card/80 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
            <Link
              to="/"
              className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-muted"
              aria-label="Back"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold text-foreground">NepARENA Music</h1>
              <p className="text-[11px] text-muted-foreground">Audio only · official tracks</p>
            </div>
            <Music2 className="h-5 w-5 text-fuchsia-400" />
          </div>
        </header>

        <div className="relative mx-auto max-w-3xl px-4 pb-28 pt-5">
          <div className="relative mb-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search songs or artists…"
              className="h-11 rounded-2xl border-border bg-muted pl-10 text-sm placeholder:text-muted-foreground focus-visible:ring-fuchsia-500/40"
            />
          </div>

          {!activeGenre ? (
            <>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Browse genres
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {genres.map((g) => {
                  const st = genreStats(g.id);
                  const first = getGenreTracks(g.id)[0];
                  const cover = first ? youtubeThumb(first.youtubeId) : "/neparena-logo.png";
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setActiveGenre(g.id)}
                      className={cn(
                        "group relative overflow-hidden rounded-2xl border border-border p-3.5 text-left shadow-lg transition hover:scale-[1.02] hover:border-border hover:shadow-xl",
                        `bg-gradient-to-br ${g.color}`,
                      )}
                    >
                      <div className="absolute -right-2 -top-2 h-20 w-20 overflow-hidden rounded-full opacity-50 ring-1 ring-border">
                        <img src={cover} alt="" className="h-full w-full object-cover" />
                      </div>
                      <span className="relative text-2xl drop-shadow">{g.emoji}</span>
                      <p className="relative mt-2 text-sm font-semibold text-foreground drop-shadow">
                        {g.label}
                      </p>
                      <p className="relative mt-0.5 text-[11px] text-foreground/70">
                        {st.count} songs · {formatDuration(st.totalSec)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveGenre(null)}
                className="mb-3 text-sm font-medium text-fuchsia-300 hover:text-fuchsia-200"
              >
                ← All genres
              </button>
              <h2 className="mb-1 text-xl font-semibold text-foreground">
                {GENRES.find((g) => g.id === activeGenre)?.emoji}{" "}
                {GENRES.find((g) => g.id === activeGenre)?.label}
              </h2>
              <p className="mb-4 text-xs text-muted-foreground">
                {tracks.length} tracks · tap to play (audio only)
              </p>
              <div className="space-y-1">
                {tracks.map((t, i) => {
                  const isCurrent = music?.track?.id === t.id;
                  const isPlaying = isCurrent && music?.playing;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => playTrack(t)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-muted",
                        isCurrent && "bg-fuchsia-500/15 ring-1 ring-fuchsia-400/30",
                      )}
                    >
                      <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">
                        {i + 1}
                      </span>
                      <img
                        src={youtubeThumb(t.youtubeId)}
                        alt=""
                        className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-border"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "truncate text-sm font-medium",
                            isCurrent ? "text-fuchsia-200" : "text-muted-foreground",
                          )}
                        >
                          {t.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{t.artist}</p>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                        {formatDuration(t.durationSec)}
                      </span>
                      <span
                        className={cn(
                          "grid h-8 w-8 shrink-0 place-items-center rounded-full",
                          isPlaying
                            ? "bg-fuchsia-500/30 text-fuchsia-200"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5 pl-0.5" />
                        )}
                      </span>
                    </button>
                  );
                })}
                {tracks.length === 0 && (
                  <p className="py-10 text-center text-sm text-muted-foreground">No songs match.</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}
