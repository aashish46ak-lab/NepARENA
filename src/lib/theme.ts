/**
 * Light / dark theme controller.
 * - Persisted in localStorage under `neparena-theme`
 * - Applied to <html class="light|dark"> before paint by the inline script in __root
 * - Keeps every surface on semantic CSS tokens (never force dark)
 */
export type ThemeMode = "light" | "dark";
export type ThemePreference = ThemeMode | "system";

const STORAGE_KEY = "neparena-theme";
const THEME_EVENT = "neparena:theme-change";

export function getStoredTheme(): ThemeMode | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

/** Stored preference including "system" (Appearance setting in /settings). */
export function getThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    /* ignore */
  }
  return "system";
}

let systemListenerAttached = false;

function attachSystemListener() {
  if (systemListenerAttached || typeof window === "undefined" || !window.matchMedia) return;
  systemListenerAttached = true;
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  const handler = () => {
    if (getThemePreference() === "system") applyTheme(getSystemTheme(), false);
  };
  if (typeof mq.addEventListener === "function") mq.addEventListener("change", handler);
  else if (typeof mq.addListener === "function") mq.addListener(handler);
}

/** Set (and persist) a Light / Dark / System preference from Appearance settings. */
export function applyThemePreference(pref: ThemePreference) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      /* private mode */
    }
  }
  if (pref === "system") {
    attachSystemListener();
    applyTheme(getSystemTheme(), false);
  } else {
    applyTheme(pref, false);
  }
}

export function getSystemTheme(): ThemeMode {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function currentTheme(): ThemeMode {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

export function applyTheme(mode: ThemeMode, persist = true) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", mode === "dark");
  root.classList.toggle("light", mode === "light");
  root.style.colorScheme = mode;
  root.dataset.theme = mode;
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* private mode */
    }
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", mode === "dark" ? "#0a0a0a" : "#f0f0f2");
  try {
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: mode }));
  } catch {
    /* ignore */
  }
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = currentTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}

export function onThemeChange(cb: (mode: ThemeMode) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<ThemeMode>).detail;
    cb(detail === "light" ? "light" : "dark");
  };
  window.addEventListener(THEME_EVENT, listener);
  return () => window.removeEventListener(THEME_EVENT, listener);
}
