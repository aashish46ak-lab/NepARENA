import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { currentTheme, onThemeChange, toggleTheme, type ThemeMode } from "@/lib/theme";

/** Accessible light/dark switch used in every chrome (platform + organizer). */
export function ThemeToggle({ className, compact = false }: { className?: string; compact?: boolean }) {
  const [mode, setMode] = useState<ThemeMode>(() => currentTheme());

  useEffect(() => {
    setMode(currentTheme());
    return onThemeChange(setMode);
  }, []);

  const dark = mode === "dark";
  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? "icon" : "sm"}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      onClick={() => setMode(toggleTheme())}
      className={cn(
        "rounded-full border border-border bg-card/70 text-foreground shadow-sm transition hover:bg-muted active:scale-95",
        compact ? "h-9 w-9" : "h-9 gap-2 px-3",
        className,
      )}
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      {!compact && <span className="text-xs font-semibold">{dark ? "Light" : "Dark"}</span>}
    </Button>
  );
}
