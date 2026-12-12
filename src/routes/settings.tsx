/**
 * User settings — account links + appearance (light/dark/system theme).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { PlatformTopBar } from "@/components/PlatformTopBar";
import { useAuth } from "@/hooks/useAuth";
import { buildSeoHead } from "@/lib/seo";
import { ArrowLeft, User, LogOut, Sparkles, Sun, Moon, Monitor } from "lucide-react";
import { applyThemePreference, getThemePreference, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { WELCOME_KEY } from "@/components/WelcomeFlow";
import {
  listSavedAccounts,
  removeSavedAccount,
  type SavedAccount,
} from "@/lib/account-switcher";
import { toast } from "sonner";

export const Route = createFileRoute("/settings")({
  ssr: false,
  head: () => ({
    ...buildSeoHead({
      title: "Settings — NepARENA",
      description: "Account settings",
      path: "/settings",
    }),
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user, signOut } = useAuth();
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [themePref, setThemePref] = useState<ThemePreference>(() => getThemePreference());

  useEffect(() => {
    setAccounts(listSavedAccounts());
  }, [user?.id]);

  return (
    <PageShell force="platform" hideChrome>
      <PlatformTopBar showLogo={false} pageTitle="Settings" />
      <div className="mx-auto max-w-lg space-y-6 px-4 pb-28 pt-4">
        <Link
          to={user ? "/members/$id" : "/"}
          params={user ? { id: user.id } : undefined}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>

        <section className="rounded-2xl border border-border bg-muted p-4">
          <h2 className="text-sm font-semibold text-foreground">Appearance</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose light, dark, or follow your device setting. Applies everywhere instantly and persists after refresh.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {([
              { value: "light", label: "Light", icon: Sun },
              { value: "dark", label: "Dark", icon: Moon },
              { value: "system", label: "System", icon: Monitor },
            ] as const).map((opt) => {
              const Icon = opt.icon;
              const selected = themePref === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setThemePref(opt.value);
                    applyThemePreference(opt.value);
                  }}
                  className={cn(
                    "flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold transition",
                    selected
                      ? "border-sky-500 bg-sky-500/10 text-foreground ring-1 ring-sky-500/50"
                      : "border-border bg-card text-muted-foreground hover:border-sky-400/40 hover:text-foreground",
                  )}
                >
                  <Icon className={cn("h-5 w-5", selected && "text-sky-500")} />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {user && (
          <section className="rounded-2xl border border-border bg-muted p-4">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Account</h2>
            <div className="space-y-1">
              <Link
                to="/members/$id"
                params={{ id: user.id }}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted"
              >
                <User className="h-4 w-4 text-sky-600 dark:text-sky-400" /> View profile
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  window.location.href = "/";
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-rose-600 dark:text-rose-300 hover:bg-muted"
              >
                <LogOut className="h-4 w-4" /> Log out
              </button>
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-muted p-4">
          <h2 className="text-sm font-semibold text-foreground">Accounts</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Switch accounts by signing out and signing in. Recently used accounts are listed for quick access.
          </p>
          <div className="mt-3 space-y-1">
            {accounts.length === 0 && (
              <p className="text-xs text-muted-foreground">No saved accounts yet. Sign in once to appear here.</p>
            )}
            {accounts.map((a) => {
              const isCurrent = user?.id === a.id;
              return (
                <div
                  key={a.id}
                  className="flex items-center gap-3 rounded-xl border border-border bg-muted px-3 py-2"
                >
                  <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-xs font-bold">
                    {a.avatar ? (
                      <img src={a.avatar} alt="" className="h-full w-full object-cover" />
                    ) : (
                      (a.name || a.email || "?")[0]?.toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{a.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{a.email}</p>
                  </div>
                  {isCurrent ? (
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400">Active</span>
                  ) : (
                    <button
                      type="button"
                      className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted"
                      onClick={async () => {
                        await signOut();
                        window.location.href = `/auth?email=${encodeURIComponent(a.email)}`;
                      }}
                    >
                      Switch
                    </button>
                  )}
                  {!isCurrent && (
                    <button
                      type="button"
                      className="text-[11px] text-muted-foreground hover:text-rose-600 dark:text-rose-300"
                      onClick={() => {
                        removeSavedAccount(a.id);
                        setAccounts(listSavedAccounts());
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              className="mt-2 w-full rounded-full border border-dashed border-border py-2 text-xs font-semibold text-muted-foreground hover:border-sky-400/40 hover:bg-sky-500/10"
              onClick={async () => {
                await signOut();
                window.location.href = "/auth";
              }}
            >
              Add another account
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-muted p-4">
          <h2 className="text-sm font-semibold text-foreground">Help</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Replay the NepARENA welcome to revisit the platform overview.
          </p>
          <button
            type="button"
            className="mt-3 inline-flex items-center gap-2 rounded-full border border-border bg-muted px-4 py-2 text-xs font-semibold text-muted-foreground transition hover:border-sky-400/40 hover:bg-sky-500/10"
            onClick={() => {
              localStorage.removeItem(WELCOME_KEY);
              toast.success("Starting the welcome…");
              window.location.href = "/";
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            Replay welcome
          </button>
        </section>
      </div>
    </PageShell>
  );
}
