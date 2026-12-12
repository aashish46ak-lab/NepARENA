import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLATFORM_NAME } from "@/lib/organizers";
import {
  onInstallPromptChange,
  triggerInstall,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa-register";

const DISMISS_KEY = "neparena-install-fab-dismissed";

/** Compact install control for top bar (not bottom FAB). */
export function InstallTopButton({ className }: { className?: string }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const alone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // @ts-expect-error iOS Safari
      window.navigator.standalone === true;
    setStandalone(alone);
    setIsIOS(/iphone|ipad|ipod/i.test(navigator.userAgent));
    if (localStorage.getItem(DISMISS_KEY) === "1") setHidden(true);
    const off = onInstallPromptChange(setDeferred);
    return () => {
      off();
    };
  }, []);

  if (standalone || hidden) return null;

  const runInstall = async () => {
    setBusy(true);
    const result = await triggerInstall();
    setBusy(false);
    if (result === "accepted") {
      setOpen(false);
      setStandalone(true);
    } else if (result === "unavailable") {
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void runInstall()}
        className={
          className ??
          "inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted"
        }
        aria-label={`Install ${PLATFORM_NAME}`}
      >
        <Download className="h-3.5 w-3.5" />
        Install
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-4 sm:items-center">
          <button type="button" className="absolute inset-0" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
            <div className="flex items-start justify-between gap-3 p-5">
              <div className="flex gap-3">
                <img
                  src="/neparena-logo-ui.png"
                  alt=""
                  className="h-14 w-14 rounded-2xl object-contain bg-card p-1.5 ring-1 ring-border"
                  onError={(e) => {
                    e.currentTarget.src = "/pwa-192x192.png";
                  }}
                />
                <div>
                  <p className="text-lg font-semibold text-muted-foreground">Install {PLATFORM_NAME}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Add to your home screen — works offline-friendly like a native app.
                  </p>
                </div>
              </div>
              <button type="button" className="text-muted-foreground hover:text-muted-foreground" onClick={() => setOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 px-5 pb-5">
              {deferred ? (
                <Button disabled={busy} className="w-full bg-foreground text-black hover:bg-white" onClick={() => void runInstall()}>
                  <Download className="mr-2 h-4 w-4" /> Install now
                </Button>
              ) : isIOS ? (
                <div className="rounded-2xl border border-border bg-muted p-4 text-sm text-muted-foreground">
                  <p className="font-medium text-muted-foreground">iPhone / iPad</p>
                  <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-muted-foreground">
                    <li>Tap <Share className="inline h-3.5 w-3.5" /> <strong>Share</strong></li>
                    <li>Scroll and tap <strong>Add to Home Screen</strong></li>
                    <li>Tap <strong>Add</strong></li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-2xl border border-border bg-muted p-4 text-sm text-muted-foreground">
                  <p className="font-medium text-muted-foreground">Install from browser menu</p>
                  <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                    <li>Open the <strong className="text-muted-foreground">⋮</strong> menu</li>
                    <li>Tap <strong className="text-muted-foreground">Install app</strong> or <strong className="text-muted-foreground">Add to Home screen</strong></li>
                  </ol>
                </div>
              )}
              <button
                type="button"
                className="w-full text-center text-xs text-muted-foreground hover:text-muted-foreground"
                onClick={() => {
                  localStorage.setItem(DISMISS_KEY, "1");
                  setHidden(true);
                  setOpen(false);
                }}
              >
                Don’t show again
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** @deprecated bottom FAB removed — use InstallTopButton */
export function InstallFAB() {
  return null;
}
