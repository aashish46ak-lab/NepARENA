/** Share helpers — WhatsApp is the primary distribution channel for form links. */
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function formShareText(title: string, url: string, fee?: number | null): string {
  const feeText = fee && fee > 0 ? ` (Entry fee: NPR ${fee})` : "";
  return `Register for ${title}${feeText} on NepARENA:\n${url}`;
}

export function absoluteUrl(path: string): string {
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path.startsWith("/") ? path : `/${path}`}`;
}
