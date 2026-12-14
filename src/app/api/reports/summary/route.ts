import { NextResponse } from "next/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadSummarySections, taxFigures } from "@/lib/reportSummary";
import { fmtEasternNow } from "@/lib/reportDates";
import { loadMonthlySales } from "@/lib/monthlySales";

// One printable document with the same boxes as the Reports page: year to date, Q1-Q4, last year.
export async function GET() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { data: settings } = await createAdminClient().from("report_settings").select("*").eq("id", 1).maybeSingle();
  const michiganPercent = Number(settings?.michigan_income_tax_percent) || 4.25;
  const federalPercent = Number(settings?.federal_income_tax_percent) || 15.3;

  const { year, sections } = await loadSummarySections(supabase, new Date());
  const [monthsThis, monthsLast] = await Promise.all([loadMonthlySales(supabase, year, { michigan: michiganPercent, federal: federalPercent }), loadMonthlySales(supabase, year - 1, { michigan: michiganPercent, federal: federalPercent })]);

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const NAVY = rgb(0.1176, 0.2275, 0.3725), WHITE = rgb(1, 1, 1), GRAY = rgb(0.4, 0.4, 0.4), EMBER = rgb(0.85, 0.376, 0.227), GREEN = rgb(0.22, 0.5, 0.34), LINE = rgb(0.85, 0.85, 0.85);
  const W = 612, H = 792;
  const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;

  let page = doc.addPage([W, H]);
  function banner() {
    page.drawRectangle({ x: 0, y: H - 80, width: W, height: 80, color: NAVY });
    page.drawText("Sunrise Wood Creations LLC", { x: 40, y: H - 38, size: 20, font: bold, color: WHITE });
    page.drawText(`Sales summary ${year}  ·  ${fmtEasternNow(new Date())}`, { x: 40, y: H - 60, size: 10, font, color: WHITE });
  }
  banner();
  let y = H - 110;
  const right = (text: string, x: number, yy: number, size: number, f = font, color = NAVY) => page.drawText(text, { x: x - f.widthOfTextAtSize(text, size), y: yy, size, font: f, color });

  for (const sec of sections) {
    const need = 24 + 8 * 20 + 28;
    if (y - need < 40) { page = doc.addPage([W, H]); banner(); y = H - 110; }
    // Title centered with a line under it.
    const tw = bold.widthOfTextAtSize(sec.title, 16);
    page.drawText(sec.title, { x: (W - tw) / 2, y, size: 16, font: bold, color: NAVY });
    page.drawLine({ start: { x: 40, y: y - 8 }, end: { x: W - 40, y: y - 8 }, thickness: 1, color: LINE });
    y -= 30;
    if (!sec.totals) {
      const t = "Hasn't started yet.";
      page.drawText(t, { x: (W - font.widthOfTextAtSize(t, 11)) / 2, y, size: 11, font, color: GRAY });
      y -= 34;
      continue;
    }
    const t = sec.totals;
    const tax = taxFigures(t, michiganPercent, federalPercent);
    const rows: [string, string, ReturnType<typeof rgb>][] = [
      ["Revenue (without sales tax)", money(t.revenue - tax.salesTax), NAVY],
      ["What you actually made (profit)", money(t.profit), t.profit >= 0 ? GREEN : EMBER],
      [sec.picketsLabel, String(t.picketsUsed), NAVY],
      ["Materials & parts cost", `-${money(t.materialsCost)}`, EMBER],
      ["Sales tax owed (6% MI)", money(tax.salesTax), EMBER],
      [`Michigan income tax (${michiganPercent}%)`, money(tax.michiganTax), EMBER],
      [`Federal income tax (${federalPercent}%)`, money(tax.federalTax), EMBER],
      ["Take-home (after all tax)", money(tax.takeHome), tax.takeHome >= 0 ? GREEN : EMBER]
    ];
    for (const [label, value, color] of rows) {
      page.drawText(label, { x: 60, y, size: 12, font, color: NAVY });
      right(value, W - 60, y, 12, bold, color);
      y -= 20;
    }
    if (sec.note) { page.drawText(sec.note.slice(0, 110), { x: 60, y, size: 8, font, color: EMBER }); y -= 12; }
    y -= 14;
  }
  // Sales by month, with quarter and year totals.
  for (const [ttl, rows] of [[`Sales by month (${year})`, monthsThis], [`Sales by month (${year - 1})`, monthsLast]] as const) {
    page = doc.addPage([W, H]); banner(); y = H - 110;
    page.drawText(ttl, { x: (W - bold.widthOfTextAtSize(ttl, 16)) / 2, y, size: 16, font: bold, color: NAVY });
    page.drawLine({ start: { x: 40, y: y - 8 }, end: { x: W - 40, y: y - 8 }, thickness: 1, color: LINE });
    y -= 32;
    page.drawText("Month", { x: 50, y, size: 10, font: bold, color: NAVY });
    right("Orders", 240, y, 10, bold); right("Customers paid", 330, y, 10, bold); right("Sales tax", 405, y, 10, bold); right("Sales (no tax)", 495, y, 10, bold); right("Profit", W - 50, y, 10, bold);
    y -= 8; page.drawLine({ start: { x: 40, y }, end: { x: W - 40, y }, thickness: 0.5, color: LINE }); y -= 16;
    for (const r of rows) {
      const f = r.kind === "month" ? font : bold;
      if (r.kind !== "month") page.drawRectangle({ x: 40, y: y - 4, width: W - 80, height: 17, color: rgb(0.93, 0.95, 0.97) });
      page.drawText(r.label, { x: 50, y, size: 10, font: f, color: NAVY });
      right(String(r.orders), 240, y, 10, f); right(money(r.paid), 330, y, 10, f); right(money(r.tax), 405, y, 10, f, EMBER); right(money(r.sales), 495, y, 10, f); right(money(r.profit), W - 50, y, 10, f, r.profit >= 0 ? GREEN : EMBER);
      y -= 19;
    }
  }
  const last = doc.getPages()[doc.getPageCount() - 1];
  last.drawText("Sales tax and Michigan income tax use real statutory rates; federal income tax is a planning estimate. Confirm exact amounts with your tax preparer.", { x: 40, y: 24, size: 7, font, color: GRAY });

  const bytes = await doc.save();
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="sales-summary-${year}.pdf"` }
  });
}
