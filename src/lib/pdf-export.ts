/**
 * Genuine multi-page PDF export for a form's submissions.
 *
 * Uses jsPDF + jspdf-autotable (vector text, real pagination, repeated table
 * headers on every page). NOT a canvas screenshot: text stays selectable,
 * long answers wrap, and avatars / organizer logo are embedded as images.
 */
import type { Registration } from "@/lib/forms";
import type { FormField, RegistrationForm } from "@/lib/forms-schema";

type ImageCache = Map<string, string | null>;

async function urlToDataUrl(url?: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function answerText(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}

function primaryName(form: RegistrationForm, row: Registration): string {
  const ignField = form.fields.find((f) => /in[- ]?game|\bign\b/i.test(f.label));
  if (ignField && row.submission_data[ignField.id]) return answerText(row.submission_data[ignField.id]);
  const nameField = form.fields.find((f) => /full\s*name|display\s*name|^name$/i.test(f.label));
  if (nameField && row.submission_data[nameField.id]) return answerText(row.submission_data[nameField.id]);
  return row.profile?.full_name || row.profile?.username || row.user_email || "Player";
}

function payLabel(row: Registration): "Paid" | "Pending" {
  return row.payment_status === "paid" ? "Paid" : "Pending";
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 2) || "P";
}

export async function downloadSubmissionsPdf(opts: {
  form: RegistrationForm;
  rows: Registration[];
  organizerName?: string;
  organizerLogo?: string | null;
}) {
  const { form, rows, organizerName, organizerLogo } = opts;
  if (!rows.length) throw new Error("There are no submissions to export.");

  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;

  const images: ImageCache = new Map();
  const logo = await urlToDataUrl(organizerLogo);
  const avatarEntries = await Promise.all(
    rows.map(async (row) => [row.id, await urlToDataUrl(row.profile?.avatar_url)] as const),
  );
  avatarEntries.forEach(([id, data]) => images.set(id, data));

  const ignField = form.fields.find((f) => /in[- ]?game|ign/i.test(f.label));
  const nameField = form.fields.find((f) => /full\s*name|display\s*name|^name$/i.test(f.label));
  const customFields: FormField[] = form.fields.filter(
    (f) =>
      f.visible &&
      !["heading", "info", "file", "image"].includes(f.field_type) &&
      f.id !== ignField?.id &&
      f.id !== nameField?.id,
  ).slice(0, 5);

  const head = [["S.N", "Player", "In-Game Name", ...customFields.map((f) => f.label), "Payment", "Submitted"]];
  const body = rows.map((row, index) => [
    String(index + 1),
    primaryName(form, row),
    ignField ? answerText(row.submission_data[ignField.id]) : "—",
    ...customFields.map((f) => answerText(row.submission_data[f.id])),
    payLabel(row),
    new Date(row.submitted_at).toLocaleDateString(),
  ]);

  const drawHeader = () => {
    const top = 22;
    let x = margin;
    if (logo) {
      try {
        doc.addImage(logo, "PNG", margin, top - 6, 34, 34);
        x = margin + 44;
      } catch {
        /* unsupported image */
      }
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text((organizerName || "Organizer").slice(0, 70), x, top + 8);

    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text((form.event_name || form.title).slice(0, 90), x, top + 24);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${rows.length} participant${rows.length === 1 ? "" : "s"}  •  Generated ${new Date().toLocaleString()}`,
      x,
      top + 36,
    );

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.8);
    doc.line(margin, top + 44, pageWidth - margin, top + 44);
  };

  autoTable(doc, {
    head,
    body,
    startY: 76,
    margin: { top: 76, left: margin, right: margin, bottom: 34 },
    theme: "grid",
    showHead: "everyPage",
    styles: {
      font: "helvetica",
      fontSize: 7.5,
      cellPadding: 4,
      overflow: "linebreak",
      valign: "middle",
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [239, 246, 255],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 8,
      halign: "left",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 26, halign: "center" },
      1: { cellWidth: 116 },
      2: { cellWidth: 92 },
      [head[0].length - 2]: { cellWidth: 52, halign: "center", fontStyle: "bold" },
      [head[0].length - 1]: { cellWidth: 58, halign: "center" },
    },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (data.column.index === 1) {
        data.cell.styles.cellPadding = { top: 4, bottom: 4, left: 30, right: 4 };
      }
      if (data.column.index === head[0].length - 2) {
        const paid = String(data.cell.raw) === "Paid";
        data.cell.styles.textColor = paid ? [4, 120, 87] : [180, 83, 9];
      }
    },
    didDrawCell: (data) => {
      if (data.section !== "body" || data.column.index !== 1) return;
      const row = rows[data.row.index];
      if (!row) return;
      const size = 18;
      const x = data.cell.x + 6;
      const y = data.cell.y + (data.cell.height - size) / 2;
      const dataUrl = images.get(row.id);
      if (dataUrl) {
        try {
          doc.addImage(dataUrl, "PNG", x, y, size, size);
          return;
        } catch {
          /* fall through to initials */
        }
      }
      doc.setFillColor(59, 130, 246);
      doc.circle(x + size / 2, y + size / 2, size / 2, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6);
      doc.text(initials(primaryName(form, row)), x + size / 2, y + size / 2 + 2, { align: "center" });
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
    },
    didDrawPage: () => {
      drawHeader();
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Generated by NepARENA", margin, pageHeight - 14);
    doc.text(`Page ${page} of ${totalPages}`, pageWidth - margin, pageHeight - 14, { align: "right" });
  }

  const safe = (form.title || "form").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  doc.save(`${safe || "form"}-submissions.pdf`);
}
