import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { fmtEasternNow } from "@/lib/reportDates";
import type { MethodSummary } from "@/lib/paymentMethods";

const NAVY = rgb(0.118, 0.227, 0.373), GRAY = rgb(0.4, 0.4, 0.4);
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function buildPaymentMethodsPdf(s: MethodSummary, year: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  let y = 740;
  page.drawText("Sunrise Wood Creations", { x: 40, y, size: 11, font: bold, color: NAVY }); y -= 22;
  page.drawText(`Sales by payment method, ${year}`, { x: 40, y, size: 18, font: bold, color: NAVY }); y -= 16;
  page.drawText(`Orders picked up in ${year}. Downloaded ${fmtEasternNow(new Date())}`, { x: 40, y, size: 9, font, color: GRAY }); y -= 30;

  const cols = [40, 230, 320, 400, 500]; // x positions; numbers are right-aligned to the next column edge
  const right = (t: string, x: number, size = 11, f = font) => page.drawText(t, { x: x - f.widthOfTextAtSize(t, size), y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  page.drawRectangle({ x: 40, y: y - 5, width: 532, height: 20, color: NAVY });
  const head = (t: string, x: number, r = true) => page.drawText(t, { x: r ? x - bold.widthOfTextAtSize(t, 9) : x, y, size: 9, font: bold, color: rgb(1, 1, 1) });
  head("Payment method", cols[0] + 6, false); head("Orders", cols[1] + 40); head("Payments", cols[2] + 50); head("Collected", cols[3] + 80); head("Share", 566);
  y -= 22;
  s.rows.forEach((r, i) => {
    if (i % 2) page.drawRectangle({ x: 40, y: y - 5, width: 532, height: 18, color: rgb(0.95, 0.96, 0.98) });
    page.drawText(r.label, { x: cols[0] + 6, y, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
    right(String(r.orders), cols[1] + 40); right(String(r.payments), cols[2] + 50); right(money(r.dollars), cols[3] + 80); right(`${(r.share * 100).toFixed(1)}%`, 566);
    y -= 18;
  });
  page.drawLine({ start: { x: 40, y: y + 12 }, end: { x: 572, y: y + 12 }, thickness: 1, color: NAVY }); y -= 4;
  page.drawText("Total", { x: cols[0] + 6, y, size: 11, font: bold, color: NAVY });
  right(String(s.totalOrders), cols[1] + 40, 11, bold); right(String(s.rows.reduce((n, r) => n + r.payments, 0)), cols[2] + 50, 11, bold); right(money(s.totalCollected), cols[3] + 80, 11, bold);
  y -= 26;
  page.drawText(`Orders with a balance still owed: ${s.unpaidOrders} (${money(s.unpaidDollars)})`, { x: 40, y, size: 10, font, color: GRAY }); y -= 28;
  ["\"Orders\" counts each sold order once per method used. An order paid in pieces (for example a Venmo deposit, then cash)",
   "shows up under both methods, so the rows can add up to more than the total. Collected includes sales tax."].forEach(t => { page.drawText(t, { x: 40, y, size: 8.5, font, color: GRAY }); y -= 12; });

  return doc;
}
