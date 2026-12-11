// Shared date helpers for the PDF reports (Eastern time).

export const MONTH_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
export function easternMidnightUtc(year: number, month: number, day: number): Date {
  for (const offsetHours of [4, 5]) {
    const guess = new Date(Date.UTC(year, month - 1, day, offsetHours, 0, 0));
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false
    }).formatToParts(guess);
    const y = Number(parts.find(p => p.type === "year")?.value);
    const m = Number(parts.find(p => p.type === "month")?.value);
    const d = Number(parts.find(p => p.type === "day")?.value);
    const h = Number(parts.find(p => p.type === "hour")?.value) % 24;
    if (y === year && m === month && d === day && h === 0) return guess;
  }
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

export function easternDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric"
  }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === "year")?.value),
    month: Number(parts.find(p => p.type === "month")?.value),
    day: Number(parts.find(p => p.type === "day")?.value)
  };
}

export function fmtDay(y: number, m: number, d: number, weekday = false) {
  const wd = weekday ? `${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}, ` : "";
  return `${wd}${MONTH_FULL[m - 1]} ${d}, ${y}`;
}
export function fmtEasternNow(now: Date) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(now) + " ET";
}

function parseYmd(v: string | null): { y: number; m: number; d: number } | null {
  const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
  if (!mm) return null;
  const y = Number(mm[1]), m = Number(mm[2]), d = Number(mm[3]);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function getDateRange(period: string, now: Date, from?: string | null, to?: string | null): { start: Date | null; end: Date; label: string; tag: string } {
  const { year, month, day } = easternDateParts(now);

  if (period === "custom") {
    const a = parseYmd(from ?? null), b = parseYmd(to ?? null);
    if (!a || !b) throw new Error("Pick both dates");
    const aT = Date.UTC(a.y, a.m - 1, a.d), bT = Date.UTC(b.y, b.m - 1, b.d);
    if (bT < aT) throw new Error("The end date is before the start date");
    const nextDay = new Date(bT + 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      start: easternMidnightUtc(a.y, a.m, a.d),
      end: easternMidnightUtc(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate()),
      label: `${fmtDay(a.y, a.m, a.d)} to ${fmtDay(b.y, b.m, b.d)}`,
      tag: `${a.y}-${pad(a.m)}-${pad(a.d)}_to_${b.y}-${pad(b.m)}-${pad(b.d)}`
    };
  }

  if (period === "today") {
    const start = easternMidnightUtc(year, month, day);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return { start, end, label: `Today - ${fmtDay(year, month, day, true)}`, tag: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
  }

  if (period === "this_week") {
    const weekdayFormatter = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });
    const weekdayShort = weekdayFormatter.format(now);
    const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekdayShort);
    const startOfWeekUtc = new Date(easternMidnightUtc(year, month, day).getTime() - weekdayIndex * 24 * 60 * 60 * 1000);
    const end = new Date(startOfWeekUtc.getTime() + 7 * 24 * 60 * 60 * 1000);
    const ws = easternDateParts(new Date(startOfWeekUtc.getTime() + 12 * 3600 * 1000));
    const we = easternDateParts(new Date(startOfWeekUtc.getTime() + 6 * 24 * 3600 * 1000 + 12 * 3600 * 1000));
    return { start: startOfWeekUtc, end, label: `Week of ${fmtDay(ws.year, ws.month, ws.day)} to ${fmtDay(we.year, we.month, we.day)}`, tag: `week-of-${ws.year}-${String(ws.month).padStart(2, "0")}-${String(ws.day).padStart(2, "0")}` };
  }

  if (period === "this_month") {
    const start = easternMidnightUtc(year, month, 1);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    return { start, end: easternMidnightUtc(nextYear, nextMonth, 1), label: `${MONTH_FULL[month - 1]} ${year}`, tag: `${year}-${String(month).padStart(2, "0")}` };
  }

  if (period === "this_quarter") {
    const quarter = Math.floor((month - 1) / 3);
    const start = easternMidnightUtc(year, quarter * 3 + 1, 1);
    let endQ = quarter + 1, endY = year;
    if (endQ > 3) { endQ = 0; endY += 1; }
    return { start, end: easternMidnightUtc(endY, endQ * 3 + 1, 1), label: `Q${quarter + 1} ${year} (${MONTH_FULL[quarter * 3]} 1 to ${MONTH_FULL[quarter * 3 + 2]} ${[31, 30, 30, 31][quarter]}, ${year})`, tag: `${year}-Q${quarter + 1}` };
  }

  if (period === "this_year") {
    return { start: easternMidnightUtc(year, 1, 1), end: easternMidnightUtc(year + 1, 1, 1), label: `${year} (January 1 to December 31, ${year})`, tag: String(year) };
  }

  if (period === "lifetime") {
    return { start: null, end: new Date(8640000000000000), label: `All time (through ${fmtDay(year, month, day)})`, tag: "all-time" };
  }

  throw new Error("Unknown period");
}

