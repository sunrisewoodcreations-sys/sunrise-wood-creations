import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadYearEnd, money } from "@/lib/yearEndReport";
import type { MonthRow } from "@/lib/monthlySales";
import { sendQuarterlyReportEmail, sendTaxReminderEmail } from "@/lib/email";
import { daysBetween, isoDate, longDate, nextIncomeTaxDate, reminderSchedule, salesTaxDate } from "@/lib/taxDueDates";
import { easternDateParts } from "@/lib/reportDates";

export type QuarterData = {
  year: number; quarter: number;
  rows: MonthRow[];            // the 3 months, then the quarter total
  total: MonthRow;
  ytdMichigan: number; ytdFederal: number;   // income tax set aside, all quarters so far this year
  michiganPercent: number; federalPercent: number;
  salesTaxDue: string; incomeTaxDue: string;  // YYYY-MM-DD
};

const QUARTER_NAMES = ["", "January to March", "April to June", "July to September", "October to December"];
export const quarterName = (q: number) => QUARTER_NAMES[q];
const NAVY = rgb(0.118, 0.227, 0.373), GRAY = rgb(0.4, 0.4, 0.4), EMBER = rgb(0.65, 0.24, 0.18), WHITE = rgb(1, 1, 1);

// The quarter that ended most recently, as of a given Eastern date.
export function lastFinishedQuarter(today = easternDateParts(new Date())): { year: number; quarter: number; endedIso: string } {
  const currentQ = Math.floor((today.month - 1) / 3) + 1;
  const q = currentQ === 1 ? 4 : currentQ - 1, year = currentQ === 1 ? today.year - 1 : today.year;
  const end = new Date(Date.UTC(year, q * 3, 0)); // last day of the quarter
  return { year, quarter: q, endedIso: isoDate(end) };
}

export async function loadQuarter(year: number, quarter: number, client?: any): Promise<QuarterData> {
  const ye = await loadYearEnd(year, client);
  const qRows = ye.rows.filter(r => r.kind === "quarter");
  const start = (quarter - 1) * 4; // rows are laid out as 3 months + a quarter row, four times
  const rows = ye.rows.slice(start, start + 4);
  const total = rows[3];
  const sum = (k: "michigan" | "federal") => qRows.slice(0, quarter).reduce((n, r) => n + r[k], 0);
  const dayAfter = isoDate(new Date(Date.UTC(year, quarter * 3, 1)));
  return {
    year, quarter, rows, total, ytdMichigan: sum("michigan"), ytdFederal: sum("federal"),
    michiganPercent: ye.michiganPercent, federalPercent: ye.federalPercent,
    salesTaxDue: salesTaxDate(year, quarter), incomeTaxDue: nextIncomeTaxDate(year, dayAfter)
  };
}

export async function buildQuarterlyPdf(d: QuarterData): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792;
  const page: PDFPage = doc.addPage([W, H]);
  page.drawRectangle({ x: 0, y: H - 90, width: W, height: 90, color: NAVY });
  page.drawText("Sunrise Wood Creations LLC", { x: 40, y: H - 45, size: 20, font: bold, color: WHITE });
  page.drawText(`Quarterly report: Q${d.quarter} ${d.year} (${quarterName(d.quarter)})`, { x: 40, y: H - 68, size: 12, font, color: WHITE });
  let y = H - 120;
  page.drawText(`Orders picked up in ${quarterName(d.quarter)}, ${d.year}`, { x: 40, y, size: 10, font: bold, color: NAVY }); y -= 13;
  page.drawText(`Created ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" }).format(new Date())} ET`, { x: 40, y, size: 9, font, color: GRAY }); y -= 30;

  const t = d.total;
  const line = (label: string, value: string, opts: { color?: ReturnType<typeof rgb>; sub?: string } = {}) => {
    page.drawText(label, { x: 40, y, size: 12, font: bold, color: NAVY });
    page.drawText(value, { x: W - 40 - bold.widthOfTextAtSize(value, 12), y, size: 12, font: bold, color: opts.color || NAVY });
    y -= 17;
    if (opts.sub) { page.drawText(opts.sub, { x: 40, y: y + 3, size: 8.5, font, color: GRAY }); y -= 10; }
  };
  line("Total sales, including sales tax", money(t.paid), { sub: `What customers paid on ${t.orders} sold order${t.orders === 1 ? "" : "s"} this quarter.` });
  y -= 14;

  // What you owe and when
  page.drawText("What you owe and when it is due", { x: 40, y, size: 12, font: bold, color: NAVY }); y -= 10;
  const box = (title: string, amount: string, due: string, sub: string) => {
    page.drawRectangle({ x: 40, y: y - 46, width: W - 80, height: 50, color: rgb(0.95, 0.96, 0.98), borderColor: rgb(0.8, 0.84, 0.9), borderWidth: 0.6 });
    page.drawText(title, { x: 50, y: y - 13, size: 11, font: bold, color: NAVY });
    page.drawText(amount, { x: W - 50 - bold.widthOfTextAtSize(amount, 13), y: y - 14, size: 13, font: bold, color: EMBER });
    page.drawText(`Due ${longDate(due)}`, { x: 50, y: y - 28, size: 10, font: bold, color: EMBER });
    page.drawText(sub, { x: 50, y: y - 40, size: 8, font, color: GRAY });
    y -= 58;
  };
  box("Michigan sales tax (quarterly return)", money(t.tax), d.salesTaxDue, `Sales tax collected on ${quarterName(d.quarter)} sales (6%). File and pay it online in Michigan Treasury Online.`);
  box("Michigan estimated income tax", money(t.michigan), d.incomeTaxDue, `Set aside this quarter at ${d.michiganPercent}%. So far this year: ${money(d.ytdMichigan)}.`);
  box("Federal estimated income tax", money(t.federal), d.incomeTaxDue, `Set aside this quarter at ${d.federalPercent}%. So far this year: ${money(d.ytdFederal)}.`);
  y -= 6;

  page.drawText("Month by month", { x: 40, y, size: 12, font: bold, color: NAVY }); y -= 8;
  const cols = [{ h: "", x: 44 }, { h: "Orders", x: 215 }, { h: "Total sales", x: 305 }, { h: "Sales tax", x: 385 }, { h: "MI income tax", x: 478 }, { h: "Federal income tax", x: 568 }];
  const right = (s: string, x: number, f: PDFFont, size: number, color = NAVY) => page.drawText(s, { x: x - f.widthOfTextAtSize(s, size), y, size, font: f, color });
  page.drawRectangle({ x: 40, y: y - 16, width: W - 80, height: 16, color: NAVY });
  y -= 12;
  page.drawText("Month", { x: 44, y, size: 8.5, font: bold, color: WHITE });
  cols.slice(1).forEach(c => right(c.h, c.x, bold, 8.5, WHITE));
  y -= 8;
  for (const r of d.rows) {
    y -= 15;
    const strong = r.kind !== "month", f = strong ? bold : font;
    if (strong) page.drawRectangle({ x: 40, y: y - 4, width: W - 80, height: 15, color: rgb(0.87, 0.9, 0.93) });
    page.drawText(r.label, { x: 44, y, size: 9, font: f, color: NAVY });
    right(String(r.orders), cols[1].x, f, 9); right(money(r.paid), cols[2].x, f, 9); right(money(r.tax), cols[3].x, f, 9, EMBER); right(money(r.michigan), cols[4].x, f, 9, EMBER); right(money(r.federal), cols[5].x, f, 9, EMBER);
  }
  y -= 26;

  const notes = [
    "Income tax amounts are what you set aside at your rates for the year (Michigan and federal, as a percent of profit after materials and parts costs).",
    "They are estimates, not payments you have made. Pay what you have set aside, minus anything you already sent in for this year.",
    "The IRS and Michigan payment periods (Jan-Mar, Apr-May, Jun-Aug, Sep-Dec) do not match calendar quarters; the due date shown is the next one.",
    "A due date on a weekend or holiday moves to the next business day. Confirm amounts and dates with your tax preparer."
  ];
  notes.forEach(n => { page.drawText(n, { x: 40, y, size: 7.5, font, color: GRAY }); y -= 10; });
  return Buffer.from(await doc.save());
}

async function recipient(admin: any) {
  const { data } = await admin.from("report_settings").select("recipient_email").eq("id", 1).maybeSingle();
  return data?.recipient_email || "sunrisewoodcreations@gmail.com";
}
async function alreadySent(admin: any, key: string) {
  const { data } = await admin.from("tax_email_log").select("key").eq("key", key).maybeSingle();
  return !!data;
}

export async function sendQuarterly(year: number, quarter: number, opts: { force?: boolean } = {}): Promise<{ sent: boolean; reason?: string }> {
  const admin = createAdminClient();
  const key = `report-${year}-Q${quarter}`;
  if (!opts.force && await alreadySent(admin, key)) return { sent: false, reason: "Already sent." };
  const d = await loadQuarter(year, quarter, admin);
  const pdfBuffer = await buildQuarterlyPdf(d);
  const sendResult: any = await sendQuarterlyReportEmail({ toEmail: await recipient(admin), data: d, pdfBuffer });
  if (sendResult?.error) throw new Error(`The email service refused it: ${sendResult.error.message || sendResult.error.name || "unknown error"}`);
  if (!opts.force) await admin.from("tax_email_log").upsert({ key });
  return { sent: true };
}

// Runs every day. Sends (1) the report for the quarter that just ended, in its first 7 days, and
// (2) a reminder one week before each due date. Each is sent once (remembered in tax_email_log).
export async function runDailyTaxEmails(): Promise<{ report?: string; reminders: string[] }> {
  const admin = createAdminClient();
  const t = easternDateParts(new Date());
  const todayIso = `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
  const out: { report?: string; reminders: string[] } = { reminders: [] };

  const last = lastFinishedQuarter(t);
  const sinceEnd = daysBetween(last.endedIso, todayIso);
  if (sinceEnd >= 1 && sinceEnd <= 7) {
    const r = await sendQuarterly(last.year, last.quarter);
    if (r.sent) out.report = `Q${last.quarter} ${last.year}`;
  }

  for (const item of reminderSchedule(t.year)) {
    const daysLeft = daysBetween(todayIso, item.date);
    if (daysLeft < 0 || daysLeft > 7) continue;
    if (await alreadySent(admin, `reminder-${item.key}`)) continue;
    // Reminders only start with this feature, so nothing for a due date whose quarter report never existed is needed.
    const qd = item.kind === "sales" ? await loadQuarter(item.taxYear, item.quarter!, admin) : null;
    const yr = item.kind === "income" ? await loadQuarter(item.taxYear, 4, admin) : null;
    const sendResult: any = await sendTaxReminderEmail({
      toEmail: await recipient(admin), kind: item.kind, dueIso: item.date, daysLeft, taxYear: item.taxYear, quarter: item.quarter,
      salesTax: qd?.total.tax, michigan: yr?.ytdMichigan, federal: yr?.ytdFederal
    });
    if (sendResult?.error) throw new Error(`The email service refused it: ${sendResult.error.message || sendResult.error.name || "unknown error"}`);
    await admin.from("tax_email_log").upsert({ key: `reminder-${item.key}` });
    out.reminders.push(item.key);
  }
  return out;
}
