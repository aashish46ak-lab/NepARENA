import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

/** Uploads a voice recording to public storage and returns its public URL. */
export async function uploadVoiceFile(file: File, userId?: string): Promise<string> {
  const ext = file.type.includes("mp4") ? "m4a" : file.type.includes("ogg") ? "ogg" : "webm";
  const path = `messages/${userId ?? "anon"}/voice-${Date.now()}.${ext}`;
  let lastError: Error | null = null;
  for (const bucket of ["uploads", "media", "public", "avatars"]) {
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      contentType: file.type || "audio/webm",
      upsert: false,
    });
    if (!error) {
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      if (data.publicUrl) return data.publicUrl;
    }
    lastError = error ? new Error(error.message) : lastError;
  }
  throw lastError ?? new Error("Voice upload failed");
}

/**
 * Asks for microphone permission the browser way: checks the permission
 * state first (so a previously-denied mic gets clear guidance instead of a
 * silent failure), then lets getUserMedia show the native prompt.
 * Returns false when recording cannot proceed (unsupported/denied).
 */
export async function ensureMicrophonePermission(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    toast.error("Voice recording needs a secure connection — open the site via HTTPS or localhost, then tap the mic again.");
    return false;
  }
  try {
    const perm = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    if (perm?.state === "denied") {
      toast.error("Microphone is blocked for this site. Allow microphone access in your browser's site settings, then tap the mic again.", { duration: 6000 });
      return false;
    }
  } catch {
    /* state unknown (older browsers): getUserMedia prompt still applies */
  }
  return true;
}

/**
 * Mic button that expands into a recording bar (Instagram-style):
 * tap mic → recording with timer → send uploads + calls onSend.
 */
export function VoiceRecorderButton({
  onSend,
  disabled = false,
  className,
  onRecordingChange,
}: {
  onSend: (file: File) => Promise<void> | void;
  disabled?: boolean;
  className?: string;
  onRecordingChange?: (recording: boolean) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [sending, setSending] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const mimeRef = useRef<string>("");
  const cancelledRef = useRef(false);

  const cleanup = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
    onRecordingChange?.(false);
    setSeconds(0);
  };

  useEffect(() => {
    return () => cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    if (disabled || recording) return;
    if (!(await ensureMicrophonePermission())) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMimeType();
      mimeRef.current = mime;
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      cancelledRef.current = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const chunks = chunksRef.current;
        const mimeType = mimeRef.current || "audio/webm";
        cleanup();
        if (wasCancelled || !chunks.length) return;
        const blob = new Blob(chunks, { type: mimeType });
        const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: mimeType });
        void (async () => {
          setSending(true);
          try {
            await onSend(file);
          } catch {
            toast.error("Could not send voice message");
          } finally {
            setSending(false);
          }
        })();
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      onRecordingChange?.(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= 60) {
            recorder.stop();
            return s;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone permission denied");
      cleanup();
    }
  };

  const stop = (sendIt: boolean) => {
    cancelledRef.current = !sendIt;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else cleanup();
  };

  if (!recording) {
    return (
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled || sending}
        onClick={() => void start()}
        aria-label="Record voice message"
        title="Record voice message"
        className={cn("h-9 w-9 shrink-0 rounded-full text-muted-foreground hover:text-foreground", className)}
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
      </Button>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2" role="status" aria-label="Recording voice message">
      <button
        type="button"
        aria-label="Cancel recording"
        onClick={() => stop(false)}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-500/15 text-rose-600 transition hover:bg-rose-500/25 dark:text-rose-400"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-full bg-rose-500/10 px-3.5">
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-rose-500" />
        <span className="truncate text-xs font-semibold text-rose-600 dark:text-rose-400">
          Recording… {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </div>
      <button
        type="button"
        aria-label="Send voice message"
        onClick={() => stop(true)}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-violet-600 text-white transition hover:opacity-90"
      >
        <Send className="h-4 w-4" />
      </button>
    </div>
  );
}
