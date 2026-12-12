/**
 * Backwards-compatible theme entry points.
 * The full light/dark implementation lives in `@/lib/theme` and <ThemeToggle />.
 */
export { applyTheme, currentTheme as readTheme, type ThemeMode } from "@/lib/theme";
export { ThemeToggle as ThemeChooser } from "@/components/ThemeToggle";
