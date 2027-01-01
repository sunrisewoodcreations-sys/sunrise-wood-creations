// Due dates for the taxes Sunrise Wood Creations pays each quarter.
//  - Federal (Form 1040-ES) and Michigan (MI-1040ES) estimated income tax share the same dates:
//    Apr 15, Jun 15, Sep 15 of the tax year and Jan 15 of the next year.
//  - Michigan sales tax, filed quarterly: the 20th of the month after the quarter (Apr 20, Jul 20, Oct 20, Jan 20).
// A date that lands on a weekend or holiday moves to the next business day.

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

function thirdMondayOfJanuary(year: number) {
  const first = utc(year, 1, 1).getUTCDay();
  return 1 + ((8 - first) % 7) + 14;
}
// Martin Luther King Jr. Day (third Monday in January) is the only holiday that can land on these dates,
// plus DC Emancipation Day (April 16), which pushes an April 15 deadline that falls right before it.
function isHoliday(d: Date) {
  if (d.getUTCMonth() === 0 && d.getUTCDate() === thirdMondayOfJanuary(d.getUTCFullYear())) return true;
  if (d.getUTCMonth() === 3) {
    const emancipationObserved = (() => {
      const e = utc(d.getUTCFullYear(), 4, 16), dow = e.getUTCDay();
      return dow === 6 ? 15 : dow === 0 ? 17 : 16;
    })();
    if (d.getUTCDate() === emancipationObserved) return true;
  }
  return false;
}
export function nextBusinessDay(d: Date): Date {
  const out = new Date(d);
  while (out.getUTCDay() === 0 || out.getUTCDay() === 6 || isHoliday(out)) out.setUTCDate(out.getUTCDate() + 1);
  return out;
}

export type DueDate = { kind: "income" | "sales"; label: string; date: string; forText: string };

// The four estimated income tax payments for a tax year.
export function incomeTaxDates(taxYear: number): string[] {
  return [utc(taxYear, 4, 15), utc(taxYear, 6, 15), utc(taxYear, 9, 15), utc(taxYear + 1, 1, 15)].map(d => isoDate(nextBusinessDay(d)));
}
// When the sales tax for a calendar quarter (1-4) is due.
export function salesTaxDate(year: number, quarter: number): string {
  const d = quarter === 4 ? utc(year + 1, 1, 20) : utc(year, quarter * 3 + 1, 20);
  return isoDate(nextBusinessDay(d));
}

// The next estimated income tax payment for a tax year on or after a given day (YYYY-MM-DD).
export function nextIncomeTaxDate(taxYear: number, fromIso: string): string {
  return incomeTaxDates(taxYear).find(d => d >= fromIso) || incomeTaxDates(taxYear)[3];
}

export const longDate = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));

// Every due date a reminder is sent for, in the year around "year" (tax years year-1 and year).
export function reminderSchedule(year: number): { key: string; kind: "income" | "sales"; date: string; taxYear: number; quarter?: number }[] {
  const out: { key: string; kind: "income" | "sales"; date: string; taxYear: number; quarter?: number }[] = [];
  for (const ty of [year - 1, year]) {
    incomeTaxDates(ty).forEach((date, i) => out.push({ key: `income-${ty}-${i + 1}`, kind: "income", date, taxYear: ty }));
    for (let q = 1; q <= 4; q++) out.push({ key: `sales-${ty}-Q${q}`, kind: "sales", date: salesTaxDate(ty, q), taxYear: ty, quarter: q });
  }
  return out;
}
export const daysBetween = (fromIso: string, toIso: string) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
