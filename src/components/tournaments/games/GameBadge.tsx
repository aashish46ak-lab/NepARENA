import { getGame } from "@/lib/games";
import { cn } from "@/lib/utils";

export function GameBadge({
  gameId,
  modeLabel,
  className,
}: {
  gameId?: string | null;
  modeLabel?: string | null;
  className?: string;
}) {
  const g = getGame(gameId);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        g.theme.badgeClass,
        className,
      )}
    >
      <span aria-hidden>{g.theme.iconHint}</span>
      {g.shortName}
      {modeLabel ? <span className="opacity-80">· {modeLabel}</span> : null}
    </span>
  );
}
