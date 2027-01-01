import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMonthlySalesWithNote, type MonthRow } from "@/lib/monthlySales";
import { loadPaymentMethodSummary, type MethodSummary } from "@/lib/paymentMethods";
import { sendYearEndReportEmail } from "@/lib/email";

export type YearEnd = {
  year: number;
  rows: MonthRow[];            // 12 months + quarter rows + year total
  total: MonthRow;
  payments: MethodSummary;
  note: string;
};

const NAVY = rgb(0.118, 0.227, 0.373), GRAY = rgb(0.4, 0.4, 0.4), GREEN = rgb(0.18, 0.49, 0.2), EMBER = rgb(0.65, 0.24, 0.18), WHITE = rgb(1, 1, 1);
export const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Everything in the year-end report, using the same rules as the rest of Reports
// (orders count in the year they were picked up; sales tax is the 6% inside the prices).
export async function loadYearEnd(year: number, client?: any): Promise<YearEnd> {
  const db = client || createAdminClient();
  const [{ rows, note }, payments] = await Promise.all([
    loadMonthlySalesWithNote(db, year, { michigan: 0, federal: 0 }),
    loadPaymentMethodSummary(db, year)
  ]);
  const total = rows.find(r => r.kind === "year")!;
  return { year, rows, total, payments, note };
}

export async function buildYearEndPdf(d: YearEnd): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792;
  const page: PDFPage = doc.addPage([W, H]);

  page.drawRectangle({ x: 0, y: H - 90, width: W, height: 90, color: NAVY });
  page.drawText("Sunrise Wood Creations LLC", { x: 40, y: H - 45, size: 20, font: bold, color: WHITE });
  page.drawText(`Year-end report ${d.year}`, { x: 40, y: H - 68, size: 12, font, color: WHITE });
  let y = H - 120;
  page.drawText(`Orders picked up January 1 to December 31, ${d.year}`, { x: 40, y, size: 10, font: bold, color: NAVY }); y -= 13;
  page.drawText(`Created ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" }).format(new Date())} ET`, { x: 40, y, size: 9, font, color: GRAY }); y -= 30;

  const t = d.total;
  const line = (label: string, value: string, opts: { color?: ReturnType<typeof rgb>; strong?: boolean; sub?: string } = {}) => {
    const f = opts.strong ? bold : font;
    page.drawText(label, { x: 40, y, size: opts.strong ? 12 : 11, font: f, color: NAVY });
    const w = f.widthOfTextAtSize(value, opts.strong ? 12 : 11);
    page.drawText(value, { x: W - 40 - w, y, size: opts.strong ? 12 : 11, font: f, color: opts.color || NAVY });
    y -= 17;
    if (opts.sub) { page.drawText(opts.sub, { x: 40, y: y + 3, size: 8.5, font, color: GRAY }); y -= 10; }
  };
  const rule = () => { page.drawLine({ start: { x: 40, y: y + 10 }, end: { x: W - 40, y: y + 10 }, thickness: 0.8, color: NAVY }); y -= 6; };

  line("Total sales, including sales tax", money(t.paid), { strong: true, sub: `What customers paid on ${t.orders} sold order${t.orders === 1 ? "" : "s"}.` }); y -= 4;
  line("Sales tax collected (6% Michigan)", money(t.tax), { color: EMBER, strong: true, sub: "This is the sales tax you collected from customers and pay in to the state." }); y -= 2;
  rule();
  line("Sales without sales tax", money(t.sales));
  line("Materials and parts costs", `-${money(t.cost)}`, { color: EMBER, sub: "Tops, frames, bags, cedar pickets, design fees and product costs entered on your orders." });
  rule();
  line("Gross profit", money(t.profit), { strong: true, color: t.profit >= 0 ? GREEN : EMBER, sub: t.sales > 0 ? `${((t.profit / t.sales) * 100).toFixed(1)}% of sales without tax.` : undefined });
  y -= 14;

  // Month by month
  page.drawText("Month by month", { x: 40, y, size: 12, font: bold, color: NAVY }); y -= 8;
  const cols: { h: string; x: number }[] = [{ h: "", x: 44 }, { h: "Orders", x: 226 }, { h: "Total sales", x: 306 }, { h: "Sales tax", x: 384 }, { h: "Sales (no tax)", x: 466 }, { h: "Gross profit", x: 568 }];
  const right = (s: string, x: number, f: PDFFont, size: number, color = NAVY) => page.drawText(s, { x: x - f.widthOfTextAtSize(s, size), y, size, font: f, color });
  page.drawRectangle({ x: 40, y: y - 16, width: W - 80, height: 16, color: NAVY });
  y -= 12;
  page.drawText("Month", { x: 44, y, size: 8.5, font: bold, color: WHITE });
  cols.slice(1).forEach(c => right(c.h, c.x, bold, 8.5, WHITE));
  y -= 8;
  for (const r of d.rows) {
    y -= 15;
    const strong = r.kind !== "month";
    const f = strong ? bold : font;
    if (r.kind !== "month") page.drawRectangle({ x: 40, y: y - 4, width: W - 80, height: 15, color: r.kind === "year" ? rgb(0.87, 0.9, 0.93) : rgb(0.94, 0.95, 0.97) });
    page.drawText(r.label, { x: 44, y, size: 9, font: f, color: NAVY });
    right(String(r.orders), cols[1].x, f, 9); right(money(r.paid), cols[2].x, f, 9); right(money(r.tax), cols[3].x, f, 9, EMBER);
    right(money(r.sales), cols[4].x, f, 9); right(money(r.profit), cols[5].x, f, 9, r.profit >= 0 ? GREEN : EMBER);
  }
  y -= 26;

  // How they paid
  page.drawText("How customers paid", { x: 40, y, size: 12, font: bold, color: NAVY }); y -= 16;
  if (d.payments.rows.length === 0) { page.drawText("No payments recorded.", { x: 40, y, size: 9, font, color: GRAY }); y -= 14; }
  for (const r of d.payments.rows) {
    page.drawText(`${r.label}`, { x: 44, y, size: 9.5, font, color: NAVY });
    right(`${r.orders} order${r.orders === 1 ? "" : "s"}`, 260, font, 9.5); right(money(r.dollars), 380, font, 9.5); right(`${(r.share * 100).toFixed(1)}%`, 440, font, 9.5, GRAY);
    y -= 14;
  }
  y -= 14;
  const notes = [
    "Sales tax is the 6% included in your prices (delivery fees marked tax-free are not taxed). Gross profit is sales without tax minus the materials and",
    "parts costs you entered; it does not include other business expenses such as tools, fuel or advertising. Confirm filing amounts with your tax preparer.",
    ...(d.note ? [d.note] : [])
  ];
  notes.forEach(n => { if (y > 30) { page.drawText(n, { x: 40, y, size: 7.5, font, color: GRAY }); y -= 10; } });

  return Buffer.from(await doc.save());
}

export async function generateAndSendYearEnd(year: number, opts: { force?: boolean } = {}): Promise<{ sent: boolean; reason?: string }> {
  const admin = createAdminClient();
  const { data: settings } = await admin.from("report_settings").select("recipient_email, year_end_enabled, year_end_last_sent_year").eq("id", 1).maybeSingle();
  if (!opts.force) {
    if (settings && settings.year_end_enabled === false) return { sent: false, reason: "Year-end report is turned off." };
    if ((settings?.year_end_last_sent_year ?? 0) >= year) return { sent: false, reason: `The ${year} year-end report was already sent.` };
  }
  const d = await loadYearEnd(year, admin);
  const pdfBuffer = await buildYearEndPdf(d);
  await sendYearEndReportEmail({
    toEmail: settings?.recipient_email || "sunrisewoodcreations@gmail.com",
    year, totalSales: d.total.paid, salesTax: d.total.tax, salesNoTax: d.total.sales, costs: d.total.cost, grossProfit: d.total.profit, orders: d.total.orders, pdfBuffer
  });
  if (!opts.force || (settings?.year_end_last_sent_year ?? 0) < year) await admin.from("report_settings").update({ year_end_last_sent_year: year }).eq("id", 1);
  return { sent: true };
}
