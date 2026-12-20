import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";

export type PdfColumn = { header: string; width: number; align?: "left" | "right" };
export type PdfBlock =
  | { kind: "heading"; text: string }
  | { kind: "pairs"; rows: [string, string][] }
  | { kind: "table"; columns: PdfColumn[]; rows: string[][]; boldLast?: boolean }
  | { kind: "note"; text: string };

const NAVY = rgb(0.118, 0.227, 0.373);
const GRAY = rgb(0.4, 0.4, 0.4);

// Builds a clean landscape letter PDF from simple blocks (headings, label/value rows, tables).
export async function buildPdf(title: string, subtitle: string, blocks: PdfBlock[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 792, H = 612, M = 36;
  const pages: PDFPage[] = [];
  let page: PDFPage, y = 0;

  const newPage = () => {
    page = doc.addPage([W, H]); pages.push(page);
    page.drawText("Sunrise Wood Creations LLC", { x: M, y: H - M, size: 9, font: bold, color: NAVY });
    page.drawText(title, { x: M, y: H - M - 16, size: 15, font: bold, color: NAVY });
    page.drawText(subtitle, { x: M, y: H - M - 30, size: 9, font, color: GRAY });
    y = H - M - 48;
  };
  const clip = (s: string, f: PDFFont, size: number, w: number) => {
    let t = (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2013\u2014]/g, "-").replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E]/g, "?");
    if (f.widthOfTextAtSize(t, size) <= w) return t;
    while (t.length > 1 && f.widthOfTextAtSize(t + "...", size) > w) t = t.slice(0, -1);
    return t + "...";
  };
  const need = (h: number) => { if (y - h < M + 14) newPage(); };

  newPage();
  for (const b of blocks) {
    if (b.kind === "heading") {
      need(30); y -= 8;
      page!.drawText(clip(b.text, bold, 11, W - 2 * M), { x: M, y, size: 11, font: bold, color: NAVY }); y -= 6;
      page!.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: NAVY }); y -= 12;
    } else if (b.kind === "note") {
      need(14);
      page!.drawText(clip(b.text, font, 8, W - 2 * M), { x: M, y, size: 8, font, color: GRAY }); y -= 12;
    } else if (b.kind === "pairs") {
      for (const [k, v] of b.rows) {
        need(14);
        page!.drawText(clip(k, font, 9.5, 300), { x: M, y, size: 9.5, font, color: rgb(0.2, 0.2, 0.2) });
        page!.drawText(clip(v, bold, 9.5, 400), { x: M + 310, y, size: 9.5, font: bold, color: rgb(0.1, 0.1, 0.1) });
        y -= 14;
      }
    } else {
      const total = b.columns.reduce((n, c) => n + c.width, 0);
      const cols = b.columns.map(c => ({ ...c, w: ((W - 2 * M) * c.width) / total }));
      const header = () => {
        need(40);
        page!.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 16, color: NAVY });
        let x = M;
        for (const c of cols) {
          const t = clip(c.header, bold, 8, c.w - 8);
          const tx = c.align === "right" ? x + c.w - 4 - bold.widthOfTextAtSize(t, 8) : x + 4;
          page!.drawText(t, { x: tx, y, size: 8, font: bold, color: rgb(1, 1, 1) });
          x += c.w;
        }
        y -= 16;
      };
      header();
      b.rows.forEach((r, i) => {
        if (y - 14 < M + 14) { newPage(); header(); }
        const last = b.boldLast && i === b.rows.length - 1;
        if (i % 2 === 1) page!.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 14, color: rgb(0.95, 0.96, 0.98) });
        let x = M;
        cols.forEach((c, ci) => {
          const f = last ? bold : font;
          const t = clip(r[ci] || "", f, 8, c.w - 8);
          const tx = c.align === "right" ? x + c.w - 4 - f.widthOfTextAtSize(t, 8) : x + 4;
          page!.drawText(t, { x: tx, y, size: 8, font: f, color: rgb(0.1, 0.1, 0.1) });
          x += c.w;
        });
        y -= 14;
      });
      y -= 6;
    }
  }
  const stamp = `Generated ${new Date().toLocaleString("en-US", { timeZone: "America/New_York" })} (Eastern)`;
  pages.forEach((p, i) => p.drawText(`${stamp}   |   Page ${i + 1} of ${pages.length}`, { x: M, y: 20, size: 7.5, font, color: GRAY }));
  return doc.save();
}

export function csvEscape(v: any): string {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: any[][]) => rows.map(r => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
