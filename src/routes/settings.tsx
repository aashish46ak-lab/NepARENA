/**
 * User settings — account links + appearance (light/dark/system theme).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { PlatformTopBar } from "@/components/PlatformTopBar";
import { useAuth } from "@/hooks/useAuth";
import { buildSeoHead } from "@/lib/seo";
import { ArrowLeft, User, LogOut, Sparkles, Sun, Moon, Monitor, Check, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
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

function GoogleGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

type GoogleState = {
  linked: boolean;
  email: string | null;
  identity: import("@supabase/supabase-js").UserIdentity | null;
  count: number;
};

function SettingsPage() {
  const { user, signOut } = useAuth();
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [themePref, setThemePref] = useState<ThemePreference>(() => getThemePreference());
  const [googleState, setGoogleState] = useState<GoogleState | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);

  useEffect(() => {
    setAccounts(listSavedAccounts());
  }, [user?.id]);

  useEffect(() => {
    if (!user) {
      setGoogleState(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const identities = data.user?.identities ?? user.identities ?? [];
      const g = identities.find((i) => i.provider === "google");
      if (cancelled) return;
      setGoogleState({
        linked: !!g,
        email: (g?.identity_data?.email as string | undefined) ?? null,
        identity: g ?? null,
        count: identities.length,
      });
      try {
        if (sessionStorage.getItem("neparena-link-google") === "1") {
          sessionStorage.removeItem("neparena-link-google");
          if (g) toast.success("Google linked — Continue with Google now opens this account.");
        }
      } catch {
        /* private mode */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const linkGoogle = async () => {
    setLinkBusy(true);
    try {
      sessionStorage.setItem("neparena-link-google", "1");
    } catch {
      /* private mode */
    }
    const { error } = await supabase.auth.linkIdentity({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/settings`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) {
      setLinkBusy(false);
      try {
        sessionStorage.removeItem("neparena-link-google");
      } catch {
        /* ignore */
      }
      const m = `${error.code ?? ""} ${error.message}`.toLowerCase();
      toast.error(
        /already|exists|linked|conflict/.test(m)
          ? "This Google account is already linked to another NepARENA account. Sign in with that Google directly, or link a different Gmail here."
          : /not enabled|unsupported|provider/.test(m)
            ? "Google sign-in isn't enabled yet. (Admin: enable Google in Supabase → Authentication → Providers.)"
            : error.message,
        { duration: 7000 },
      );
    }
    // On success the browser redirects to Google, then back to
    // /settings with the identity linked — the effect above confirms it.
  };

  const unlinkGoogle = async () => {
    if (!googleState?.identity) return;
    if (!confirm("Unlink Google from this account? You can still sign in with your password.")) return;
    setLinkBusy(true);
    const { error } = await supabase.auth.unlinkIdentity(googleState.identity);
    setLinkBusy(false);
    if (error) {
      toast.error(
        /last|only|at least one/.test(error.message)
          ? "You can't unlink your only sign-in method. Set a password first, then unlink."
          : error.message,
      );
      return;
    }
    setGoogleState((prev) =>
      prev ? { ...prev, linked: false, email: null, identity: null } : prev,
    );
    toast.success("Google unlinked from this account.");
  };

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
              {googleState ? (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white ring-1 ring-border">
                    <GoogleGlyph className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      {googleState.linked ? "Google connected" : "Google not connected"}
                      {googleState.linked ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" /> : null}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {googleState.linked
                        ? (googleState.email ?? user.email)
                        : "Link your Gmail — then Continue with Google signs into this account."}
                    </p>
                  </div>
                  {googleState.linked ? (
                    googleState.count > 1 ? (
                      <button
                        type="button"
                        disabled={linkBusy}
                        onClick={() => void unlinkGoogle()}
                        className="shrink-0 rounded-full border border-border px-3 py-1.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300"
                      >
                        {linkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Unlink"}
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      disabled={linkBusy}
                      onClick={() => void linkGoogle()}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#3c4043] shadow-sm ring-1 ring-border transition hover:bg-gray-50 disabled:opacity-50"
                    >
                      {linkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Link Google
                    </button>
                  )}
                </div>
              ) : null}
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
