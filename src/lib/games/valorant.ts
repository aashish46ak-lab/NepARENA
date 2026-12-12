/**
 * Valorant-specific tournament modes + Riot ID handling.
 * Modes: 5v5 Standard (team of 5), 2v2 Skirmish (duo), 1v1 Skirmish (solo).
 * Riot IDs look like `emperor#SHIN` (username 3-16 chars + #tag 2-5 chars).
 */

export type ValorantMode = "5v5_standard" | "2v2_skirmish" | "1v1_skirmish";

export const VALORANT_MODES: Record<
  ValorantMode,
  { id: ValorantMode; label: string; shortLabel: string; teamSize: number; description: string }
> = {
  "5v5_standard": {
    id: "5v5_standard",
    label: "5v5 Standard Tournament",
    shortLabel: "5v5",
    teamSize: 5,
    description: "Full team of 5 — captain plus four players, bracket series.",
  },
  "2v2_skirmish": {
    id: "2v2_skirmish",
    label: "2v2 Skirmish",
    shortLabel: "2v2 Skirmish",
    teamSize: 2,
    description: "Fast duo queue — captain plus one teammate.",
  },
  "1v1_skirmish": {
    id: "1v1_skirmish",
    label: "1v1 Skirmish",
    shortLabel: "1v1 Skirmish",
    teamSize: 1,
    description: "Solo duels — one player, one Riot ID.",
  },
};

export const VALORANT_MODE_IDS = Object.keys(VALORANT_MODES) as ValorantMode[];

export function isValorantMode(v: unknown): v is ValorantMode {
  return typeof v === "string" && v in VALORANT_MODES;
}

export function teamSizeForMode(mode: ValorantMode): number {
  return VALORANT_MODES[mode].teamSize;
}

/** Registry participant-mode that corresponds to a Valorant mode. */
export function participantModeForValorant(mode: ValorantMode): string {
  return mode === "5v5_standard" ? "team_5v5" : mode === "2v2_skirmish" ? "duo" : "1v1";
}

/**
 * Resolves the Valorant mode for a tournament from its stored config:
 * game_config.participant_mode (wizard) -> format_config.valorantMode ->
 * legacy participant modes -> 5v5_standard default.
 */
export function resolveValorantMode(t: {
  game_config?: Record<string, unknown> | null;
  format_config?: Record<string, unknown> | null;
}): ValorantMode {
  const fromGameConfig = t.game_config?.participant_mode;
  if (isValorantMode(fromGameConfig)) return fromGameConfig;
  const fromFormat = t.format_config?.valorantMode;
  if (isValorantMode(fromFormat)) return fromFormat;
  const legacy = t.format_config?.gameMode;
  if (legacy === "duo") return "2v2_skirmish";
  if (legacy === "1v1" || legacy === "solo") return "1v1_skirmish";
  return "5v5_standard";
}

export type RiotIdParseResult =
  | { ok: true; username: string; tag: string; formatted: string }
  | { ok: false; error: string };

const USERNAME_RE = /^[A-Za-z0-9 _.\-]+$/;
const TAG_RE = /^[A-Za-z0-9]{2,5}$/;

/**
 * Validates a Riot ID from separate username/tag inputs.
 * Auto-splits pasted `name#TAG` values in the username box and strips
 * duplicate `#` characters typed into the tag box.
 */
export function parseAndValidateRiotId(usernameInput: string, tagInput: string): RiotIdParseResult {
  let username = (usernameInput ?? "").trim();
  let tag = (tagInput ?? "").trim();

  if (username.includes("#")) {
    const [before, ...rest] = username.split("#");
    username = (before ?? "").trim();
    if (!tag) tag = rest.join("").trim();
  }
  tag = tag.replace(/^#+/, "").replace(/#/g, "").trim();
  username = username.replace(/#/g, "").trim();

  if (!username) return { ok: false, error: "Enter your in-game username" };
  if (username.length < 3 || username.length > 16) {
    return { ok: false, error: "Username must be 3–16 characters" };
  }
  if (!USERNAME_RE.test(username)) {
    return { ok: false, error: "Username can only contain letters, numbers, spaces, . _ -" };
  }
  if (!tag) return { ok: false, error: "Enter your #tag code" };
  if (!TAG_RE.test(tag)) {
    return { ok: false, error: "#tag must be 2–5 letters or numbers (e.g. SHIN)" };
  }
  return { ok: true, username, tag, formatted: `${username}#${tag}` };
}

/** Splits a formatted `username#TAG` string; null when malformed. */
export function splitRiotId(formatted: string): { username: string; tag: string } | null {
  const idx = formatted.indexOf("#");
  if (idx <= 0 || idx === formatted.length - 1) return null;
  return {
    username: formatted.slice(0, idx),
    tag: formatted.slice(idx + 1).replace(/#/g, ""),
  };
}

/** Validates a full roster of formatted Riot IDs (size + duplicates). */
export function validateRosterRiotIds(
  formattedIds: string[],
  expectedSize: number,
): { ok: true; normalized: string[] } | { ok: false; error: string } {
  if (formattedIds.length !== expectedSize) {
    return { ok: false, error: `This mode needs exactly ${expectedSize} Riot ID${expectedSize === 1 ? "" : "s"}` };
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of formattedIds) {
    const parts = splitRiotId(raw.trim());
    if (!parts) return { ok: false, error: `"${raw}" is not a valid Riot ID (use name#TAG)` };
    const parsed = parseAndValidateRiotId(parts.username, parts.tag);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const key = parsed.formatted.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `Duplicate Riot ID in roster: ${parsed.formatted}` };
    seen.add(key);
    normalized.push(parsed.formatted);
  }
  return { ok: true, normalized };
}

/** Display helpers for stored participant Riot data. */
export function captainRiotId(p: {
  riot_id?: string | null;
  roster?: unknown;
}): string {
  if (p.riot_id) return p.riot_id;
  const roster = parseRoster(p.roster);
  return roster[0] ?? "";
}

export function parseRoster(roster: unknown): string[] {
  const arr: unknown[] = Array.isArray(roster)
    ? roster
    : typeof roster === "string" && roster.trim().startsWith("[")
      ? (() => {
          try {
            const parsed: unknown = JSON.parse(roster);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === "string" && item.trim()) out.push(item.trim());
    else if (item && typeof item === "object") {
      const o = item as { riotId?: unknown; riot_id?: unknown; formatted?: unknown };
      const v = o.riotId ?? o.riot_id ?? o.formatted;
      if (typeof v === "string" && v.trim()) out.push(v.trim());
    }
  }
  return out;
}
