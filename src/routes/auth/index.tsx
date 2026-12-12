import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Mail, Lock, User, Loader2, Eye, EyeOff, LogIn, UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { handleError, sanitizeEmail } from "@/lib/security";

export const Route = createFileRoute("/auth/")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { email?: string } => ({
    email: typeof s.email === "string" ? s.email : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Sign in — NepARENA" },
      { name: "description", content: "Sign in or create your NepARENA account to join tournaments and communities." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AuthPage,
});

type Mode = "login" | "signup" | "forgot";

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}
const emailSchema = z.string().trim().email().max(255);

/** Turn raw Supabase/Google OAuth errors into plain guidance. */
function googleErrorMessage(raw: string, code?: string | null): string {
  const m = `${code ?? ""} ${raw}`.toLowerCase();
  if (/identity_already_exists|already.*(linked|exists)|email.*conflict|same.*email/.test(m)) {
    return "An account with this Gmail already exists. Sign in with your password below, then link Google in Settings → Account — after that, Continue with Google opens this same account.";
  }
  if (/not enabled|unsupported|provider/.test(m)) {
    return "Google sign-in isn't enabled yet — use email below. (Admin: enable Google in Supabase → Authentication → Providers.)";
  }
  if (/denied|cancel/.test(m)) return "Google sign-in was cancelled.";
  return decodeURIComponent(raw);
}

function AuthPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const search = Route.useSearch();
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(search.email ?? "");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading || !user) return;
    void (async () => {
      const { data: memberships } = await supabase
        .from("organizer_members")
        .select("id")
        .eq("user_id", user.id)
        .limit(1);
      if (memberships && memberships.length > 0) {
        router.navigate({ to: "/dashboard", search: { t: "dashboard" }, replace: true });
      } else {
        router.navigate({ to: "/", replace: true });
      }
    })();
  }, [loading, user, router]);

  useEffect(() => {
    if (search.email) setEmail(search.email);
  }, [search.email]);

  // Surface OAuth (Google) failures returned as ?error=... params.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error_description") || params.get("error");
    if (err) {
      toast.error(googleErrorMessage(err, params.get("error_code")), { duration: 7000 });
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const googleSignIn = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) {
      setBusy(false);
      toast.error(googleErrorMessage(error.message, error.code), { duration: 7000 });
    }
    // On success the browser redirects to Google, then back to /auth
    // with a session — the user effect above routes onward. If the
    // Gmail already belongs to a NepARENA account, Supabase links the
    // Google identity to that same user (verified emails), so the
    // visitor lands in their existing account, not a duplicate.
  };

  const login = async () => {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) { toast.error("Please enter a valid email."); return; }
    if (!password) { toast.error("Enter your password."); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: parsed.data, password });
    setBusy(false);
    if (error) {
      const msg = error.message === "Invalid login credentials" ? "Incorrect email or password." : handleError(error, "auth.login");
      toast.error(msg);
      return;
    }
    toast.success("Welcome back!");
  };

  const sendReset = async () => {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) { toast.error("Enter a valid email."); return; }
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) { toast.error(handleError(error, "auth.resetPassword")); return; }
    toast.success("Password reset link sent — check your email.");
    setMode("login");
  };

  const signup = async () => {
    if (!name.trim()) { toast.error("Enter your name."); return; }
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) { toast.error("Please enter a valid email."); return; }
    if (password.length < 6) { toast.error("Password must be at least 6 characters."); return; }
    setBusy(true);
    const { error } = await supabase.auth.signUp({
      email: parsed.data,
      password,
      options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) { toast.error(handleError(error, "auth.signup")); return; }
    try {
      sessionStorage.setItem("neparena-email", parsed.data);
      sessionStorage.setItem("neparena-otp-type", "signup");
      sessionStorage.setItem("neparena-fullname", name.trim());
    } catch {
      /* private mode */
    }
    toast.success("Check your email for the 6-digit code.");
    void router.navigate({
      to: "/auth/verify",
      search: { email: parsed.data, type: "signup" },
    });
  };

  if (loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4 py-12">
      <div className="mb-8 text-center">
        <img
          src="/neparena-logo-ui.png"
          alt="NepARENA"
          width={256}
          height={256}
          className="mx-auto mb-5 h-36 w-36 object-contain"
        />
        <h1 className="text-2xl font-bold text-foreground">{mode === "login" ? "Welcome back" : mode === "signup" ? "Create account" : "Forgot password?"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">NepARENA — multi-organizer esports</p>
      </div>
      <div className="space-y-4 rounded-2xl border border-border bg-muted p-6">
        {mode !== "forgot" ? (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void googleSignIn()}
              className="min-h-[48px] w-full gap-2.5 rounded-full border-border bg-white text-[15px] font-medium text-[#3c4043] shadow-sm transition hover:bg-gray-50 dark:bg-white dark:text-[#3c4043] dark:hover:bg-gray-100"
            >
              <GoogleIcon className="h-5 w-5 shrink-0" />
              Continue with Google
            </Button>
            <p className="-mt-1 text-center text-[11px] leading-relaxed text-muted-foreground">
              Already have an account with this Gmail? Google sign-in opens that same account.
            </p>
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        ) : null}
        {mode === "signup" && (
          <div className="space-y-1.5">
            <Label>Name</Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-10" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-10" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" />
          </div>
        </div>
        {mode === "forgot" ? (
          <p className="-mt-1 text-sm text-muted-foreground">
            Enter your account email and we&apos;ll send you a link to set a new password.
          </p>
        ) : null}
        {mode !== "forgot" ? (
        <div className="space-y-1.5">
          <Label>Password</Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-10 pr-10" type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setShowPw((v) => !v)}>
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        ) : null}
        {mode === "login" ? (
          <div className="text-right">
            <button
              type="button"
              className="text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
              onClick={() => setMode("forgot")}
            >
              Forgot password?
            </button>
          </div>
        ) : null}
        <Button className="w-full" disabled={busy} onClick={() => void (mode === "login" ? login() : mode === "signup" ? signup() : sendReset())}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "login" ? <><LogIn className="mr-2 h-4 w-4" /> Sign in</> : mode === "signup" ? <><UserPlus className="mr-2 h-4 w-4" /> Sign up</> : "Send reset link"}
        </Button>
        <button type="button" className="w-full text-center text-sm text-sky-600 dark:text-sky-400 hover:underline" onClick={() => setMode(mode === "forgot" ? "login" : mode === "login" ? "signup" : "login")}>
          {mode === "forgot" ? "Back to sign in" : mode === "login" ? "Need an account? Sign up" : "Already have an account? Sign in"}
        </button>
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
        <Link to="/" className="hover:text-foreground">← Back home</Link>
      </p>
    </div>
  );
}
