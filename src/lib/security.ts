/**
 * Client-side security helpers for NepARENA.
 * Real enforcement is Supabase RLS + SECURITY DEFINER RPCs.
 * These helpers prevent accidental client misuse and strip noisy errors.
 */
import { supabase } from "./supabase";
import { isSuperAdminEmail } from "./organizers";

/**
 * Validates a URL for safe use in links, redirects, or iframe sources.
 * Only allows http: and https: protocols. Blocks javascript:, data:, vbscript:, etc.
 * Returns the normalized URL string if valid, throws if invalid.
 */
export function validateUrl(input: string | null | undefined, allowedProtocols = ["http:", "https:"]): string {
  if (!input || typeof input !== "string") {
    throw new Error("Invalid URL: empty or not a string");
  }
  const trimmed = input.trim();
  if (!trimmed) throw new Error("Invalid URL: empty");
  try {
    const url = new URL(trimmed);
    if (!allowedProtocols.includes(url.protocol)) {
      throw new Error(`Invalid URL: protocol ${url.protocol} not allowed`);
    }
    // Block localhost/private IPs in production if needed
    // (Commented out to allow local development)
    // if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    //   throw new Error("Invalid URL: localhost not allowed in production");
    // }
    return url.toString();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Invalid URL:")) throw e;
    throw new Error("Invalid URL format");
  }
}

/**
 * Sanitizes a string for safe use in PostgREST filter expressions (.filter(), .ilike(), .or(), etc.)
 * Removes characters that could break query syntax or be used for injection.
 * Also limits length to prevent DoS via oversized filter values.
 */
export function sanitizeFilterValue(input: unknown, maxLength = 200): string {
  if (input === null || input === undefined) return "";
  const str = String(input).trim();
  if (!str) return "";
  // Remove PostgREST filter syntax characters: . , ( ) * % _ 
  // Also remove control characters and limit length
  return str
    .replace(/[.,()*%_]/g, "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .slice(0, maxLength);
}

/**
 * Escapes a user term for use inside a LIKE/ILIKE pattern so `%`, `_` and `\`
 * are matched literally instead of acting as wildcards. Pair with ilikePattern.
 */
export function escapeLikePattern(input: unknown, maxLength = 200): string {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .slice(0, maxLength);
}

/** Builds a safe contains-pattern (`%term%`) for .ilike() calls. */
export function ilikePattern(input: unknown): string {
  return `%${escapeLikePattern(input)}%`;
}

/** True when the value looks like a route slug (lowercase, hyphens, 1-80 chars). */
export function isSlugParam(input: unknown): boolean {
  return typeof input === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input) && input.length <= 80;
}

/** True when the value is a well-formed UUID (route :id / :dashboardid params). */
export function isUuidParam(input: unknown): boolean {
  return sanitizeUuid(input) !== "";
}

/**
 * Sanitizes a string for safe use in RPC function parameters.
 * Strips dangerous characters and limits length.
 */
export function sanitizeRpcParam(input: unknown, maxLength = 500): string {
  if (input === null || input === undefined) return "";
  const str = String(input).trim();
  if (!str) return "";
  // Allow alphanumeric, spaces, basic punctuation for user-facing text
  // Remove control characters and limit length
  return str
    .replace(/[\x00-\x1F\x7F]/g, "")
    .slice(0, maxLength);
}

/**
 * Sanitizes an email address for safe use in queries.
 * Basic validation and normalization.
 */
export function sanitizeEmail(input: unknown): string {
  if (!input) return "";
  const str = String(input).trim().toLowerCase();
  // Basic email format check
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) return "";
  return str.slice(0, 254); // RFC 5321 limit
}

/**
 * Sanitizes a UUID for safe use in .eq(), .in(), etc.
 * Returns empty string if not a valid UUID format.
 */
export function sanitizeUuid(input: unknown): string {
  if (!input) return "";
  const str = String(input).trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str)) {
    return "";
  }
  return str;
}

/**
 * Safe wrapper for Supabase .or() filter builder.
 * Sanitizes each condition value before building the expression.
 */
export function safeOrFilter(conditions: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [field, value] of Object.entries(conditions)) {
    const sanitized = sanitizeFilterValue(value);
    if (sanitized) {
      parts.push(`${field}.ilike.%${sanitized}%`);
    }
  }
  return parts.join(",");
}

/**
 * Safe wrapper for Supabase .ilike() filter.
 */
export function safeIlikeFilter(field: string, value: unknown): string | null {
  const sanitized = sanitizeFilterValue(value);
  if (!sanitized) return null;
  return `${field}.ilike.%${sanitized}%`;
}

/**
 * Logs full error details to console.error but returns a user-friendly message.
 * Use this in catch blocks before showing toast notifications.
 */
export function handleError(err: unknown, context?: string): string {
  // Log full error for debugging
  if (context) {
    console.error(`[${context}]`, err);
  } else {
    console.error(err);
  }
  return publicErrorMessage(err);
}

export function publicErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (!err) return fallback;
  const raw =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : typeof err === "object" && err && "message" in err
          ? String((err as { message: unknown }).message)
          : fallback;

  // Never surface internal DB / schema details to end users — but keep
  // schema/setup failures distinct from real permission denials so the
  // user (and support) can tell a missing migration from an RLS reject.
  const lower = raw.toLowerCase();
  const code = (err as { code?: string } | null)?.code ?? "";
  const isSchemaError =
    code === "42703" ||
    code === "42P01" ||
    code === "42P13" ||
    code.startsWith("PGRST") ||
    lower.includes("schema cache") ||
    lower.includes("does not exist") ||
    lower.includes("could not find the table") ||
    lower.includes("could not find the function") ||
    lower.includes("column") ||
    lower.includes("relation");
  if (isSchemaError) {
    return "This feature needs a database update — run the latest SQL migrations in Supabase (supabase-setup/), then try again.";
  }
  if (
    code === "42501" ||
    lower.includes("permission denied") ||
    lower.includes("row-level security") ||
    lower.includes("violates row-level security") ||
    lower.includes("jwt") ||
    lower === "forbidden" ||
    lower.includes("not authorized")
  ) {
    return "You don't have permission to do that.";
  }
  if (raw.length > 160) return fallback;
  return raw || fallback;
}

export async function requireSessionUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error("Sign in required");
  }
  return data.user.id;
}

export async function requireSameUser(claimedUserId: string): Promise<string> {
  const uid = await requireSessionUserId();
  if (uid !== claimedUserId) {
    throw new Error("Unauthorized");
  }
  return uid;
}

export function assertSuperAdminEmail(email: string | null | undefined): void {
  if (!isSuperAdminEmail(email)) {
    throw new Error("Forbidden");
  }
}
