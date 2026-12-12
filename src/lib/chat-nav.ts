/**
 * Bottom-nav visibility while chatting: the mobile bottom bar (and page
 * bottom padding) hide ONLY when a specific conversation is open,
 * not on the whole messages list. Synced via sessionStorage + a window
 * event so PageShell and BottomNav stay in agreement.
 */
const KEY = "neparena-chat-open";
export const CHAT_OPEN_EVENT = "neparena:chat-open";

export function setChatOpen(open: boolean) {
  try {
    sessionStorage.setItem(KEY, open ? "1" : "0");
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent<boolean>(CHAT_OPEN_EVENT, { detail: open }));
  } catch {
    /* ignore */
  }
}

export function isChatOpenStored(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function subscribeChatOpen(cb: (open: boolean) => void): () => void {
  const handler = (e: Event) => cb(!!(e as CustomEvent<boolean>).detail);
  window.addEventListener(CHAT_OPEN_EVENT, handler);
  return () => window.removeEventListener(CHAT_OPEN_EVENT, handler);
}
