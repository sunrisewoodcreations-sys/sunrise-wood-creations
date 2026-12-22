import { loadTaxRateTable, ratesForYear } from "@/lib/taxRates";
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sumCostParts } from "@/lib/costBreakdown";
import { getYearlyCedar } from "@/lib/yearlyPickets";

const SALES_TAX_RATE = 0.06; // Michigan

function easternMidnightUtc(year: number, month: number, day: number): Date {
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

function easternDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric"
  }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === "year")?.value),
    month: Number(parts.find(p => p.type === "month")?.value),
    day: Number(parts.find(p => p.type === "day")?.value)
  };
}

const MONTH_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
function fmtDay(y: number, m: number, d: number, weekday = false) {
  const wd = weekday ? `${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}, ` : "";
  return `${wd}${MONTH_FULL[m - 1]} ${d}, ${y}`;
}
function fmtEasternNow(now: Date) {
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

function getDateRange(period: string, now: Date, from?: string | null, to?: string | null): { start: Date | null; end: Date; label: string; tag: string } {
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

export async function GET(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();

  if (adminProfile?.role !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const period = req.nextUrl.searchParams.get("period") || "this_month";
  const byCustomer = req.nextUrl.searchParams.get("groupBy") === "customer";
  let range;
  try {
    range = getDateRange(period, new Date(), req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to"));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message === "Unknown period" ? "Invalid period" : e?.message || "Invalid period" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Income-tax set-aside uses the rates saved for the year the report period ends in.
  const rateYear = new Date(range.end.getTime() - 86400000).getUTCFullYear();
  const { michigan: michiganPercent, federal: federalPercent } = ratesForYear(await loadTaxRateTable(admin), rateYear);

  let pickupQuery = admin
    .from("order_status_history")
    .select("order_id, created_at")
    .eq("status", "picked_up")
    .lt("created_at", range.end.toISOString());
  if (range.start) pickupQuery = pickupQuery.gte("created_at", range.start.toISOString());

  const { data: pickupEvents, error: pickupError } = await pickupQuery;
  if (pickupError) {
    return NextResponse.json({ error: pickupError.message }, { status: 400 });
  }

  const pickedUpOrderIds: string[] = [];
  const seenOrderIds = new Set<string>();
  (pickupEvents || []).forEach((ev: any) => {
    if (!seenOrderIds.has(ev.order_id)) {
      seenOrderIds.add(ev.order_id);
      pickedUpOrderIds.push(ev.order_id);
    }
  });

  const { data: ordersInRange, error: ordersError } = pickedUpOrderIds.length > 0
    ? await admin
        .from("orders")
        .select("id, customer_id, title, product_type, quantity, price_cents, product_id, material_cost_cents, top_cost_cents, frame_cost_cents, bags_cost_cents, design_cost_cents, created_at, products:product_id(name, cost_cents)")
        .in("id", pickedUpOrderIds)
    : { data: [] as any[], error: null };
  if (ordersError) {
    return NextResponse.json({ error: ordersError.message }, { status: 400 });
  }

  const orderIds = (ordersInRange || []).map((o: any) => o.id);

  const { data: itemRows } = orderIds.length > 0
    ? await admin
        .from("order_items")
        .select("order_id, title, product_type, quantity, unit_price_cents, tax_exempt, product_id, material_cost_cents, top_cost_cents, frame_cost_cents, bags_cost_cents, design_cost_cents, products:product_id(name, cost_cents)")
        .in("order_id", orderIds)
    : { data: [] as any[] };

  // Customer names, when grouping by customer.
  const customerOfOrder: Record<string, string> = {};
  const nameOfCustomer: Record<string, string> = {};
  if (byCustomer) {
    (ordersInRange || []).forEach((o: any) => { customerOfOrder[o.id] = o.customer_id; });
    const custIds = Array.from(new Set(Object.values(customerOfOrder).filter(Boolean)));
    if (custIds.length > 0) {
      const { data: custs } = await admin.from("profiles").select("id, full_name, email").in("id", custIds);
      (custs || []).forEach((c: any) => { nameOfCustomer[c.id] = c.full_name || c.email || "Customer"; });
    }
  }
  const groupKey = (orderId: string, itemName: string) => byCustomer ? (nameOfCustomer[customerOfOrder[orderId]] || "Unknown customer") : itemName;

  const orderIdsWithItems = new Set((itemRows || []).map((it: any) => it.order_id));

  const itemTotals: Record<string, { qty: number; revenueCents: number; exemptCents: number; costCents: number }> = {};

  (itemRows || []).forEach((it: any) => {
    const key = groupKey(it.order_id, it.products?.name || it.title || "Untitled");
    if (!itemTotals[key]) itemTotals[key] = { qty: 0, revenueCents: 0, exemptCents: 0, costCents: 0 };
    itemTotals[key].qty += it.quantity || 1;
    itemTotals[key].revenueCents += (it.unit_price_cents || 0) * (it.quantity || 1);
    if (it.tax_exempt) itemTotals[key].exemptCents += (it.unit_price_cents || 0) * (it.quantity || 1);

    if (it.material_cost_cents != null) {
      itemTotals[key].costCents += it.material_cost_cents;
    } else {
      itemTotals[key].costCents += (it.products?.cost_cents || 0) * (it.quantity || 1);
    }
  });

  (ordersInRange || []).forEach((o: any) => {
    if (orderIdsWithItems.has(o.id)) return;
    const key = groupKey(o.id, o.products?.name || o.title || "Untitled");
    if (!itemTotals[key]) itemTotals[key] = { qty: 0, revenueCents: 0, exemptCents: 0, costCents: 0 };
    itemTotals[key].qty += o.quantity || 1;
    itemTotals[key].revenueCents += o.price_cents || 0;

    if (o.material_cost_cents != null) {
      itemTotals[key].costCents += o.material_cost_cents;
    } else {
      itemTotals[key].costCents += (o.products?.cost_cents || 0) * (o.quantity || 1);
    }
  });

  const rows = Object.entries(itemTotals)
    .map(([name, v]) => ({
      name,
      qty: v.qty,
      revenue: v.revenueCents / 100,
      exempt: v.exemptCents / 100,
      net: ((v.revenueCents - v.exemptCents) / (1 + SALES_TAX_RATE) + v.exemptCents) / 100,
      cost: v.costCents / 100,
      profit: ((v.revenueCents - v.exemptCents) / (1 + SALES_TAX_RATE) + v.exemptCents - v.costCents) / 100
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const grandRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  // Whole-year picket total (Pickets page): add the cedar cost that sold orders don't already show.
  const trackedParts = sumCostParts(itemRows || [], ordersInRange || []);
  let cedarExtra = 0;
  let yearlyPickets: number | null = null;
  if (period === "this_year" || period === "lifetime") {
    try {
      const yc = await getYearlyCedar(admin, easternDateParts(new Date()).year, trackedParts.cedarCents);
      if (yc) { cedarExtra = yc.extraCents; yearlyPickets = yc.pickets; }
    } catch (e) { console.error("Yearly cedar failed:", e); }
  }
  const grandCost = rows.reduce((sum, r) => sum + r.cost, 0) + cedarExtra / 100;
  const grandNet = rows.reduce((sum, r) => sum + r.net, 0); // revenue without sales tax
  const grandProfit = grandNet - grandCost; // excludes sales tax
  const grandQty = rows.reduce((sum, r) => sum + r.qty, 0);

  const salesTaxOwed = grandRevenue - grandNet;
  const michiganIncomeTaxOwed = grandProfit > 0 ? grandProfit * (michiganPercent / 100) : 0;
  const federalIncomeTaxOwed = grandProfit > 0 ? grandProfit * (federalPercent / 100) : 0;

  const parts = sumCostParts(itemRows || [], ordersInRange || []);
  const salesBeforeTax = grandNet;

  // Build the PDF.
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const NAVY = rgb(0.1176, 0.2275, 0.3725);
  const WHITE = rgb(1, 1, 1);
  const GRAY = rgb(0.4, 0.4, 0.4);
  const EMBER = rgb(0.85, 0.376, 0.227);
  const GREEN = rgb(0.22, 0.5, 0.34);
  const LIGHT_LINE = rgb(0.85, 0.85, 0.85);

  page.drawRectangle({ x: 0, y: height - 90, width, height: 90, color: NAVY });
  page.drawText("Sunrise Wood Creations LLC", { x: 40, y: height - 45, size: 20, font: bold, color: WHITE });
  page.drawText(byCustomer ? "Sales by customer report" : "Sales by item report", { x: 40, y: height - 68, size: 12, font, color: WHITE });

  let y = height - 120;
  page.drawText(`Period: ${range.label}`, { x: 40, y, size: 12, font: bold, color: NAVY });
  y -= 16;
  page.drawText(`Downloaded: ${fmtEasternNow(new Date())}`, { x: 40, y, size: 9, font, color: GRAY });
  y -= 24;

  const col = { name: 40, qty: 280, revenue: 340, cost: 420, profit: 500 };
  page.drawLine({ start: { x: 40, y: y + 14 }, end: { x: width - 40, y: y + 14 }, thickness: 1, color: LIGHT_LINE });
  page.drawText(byCustomer ? "Customer" : "Item", { x: col.name, y, size: 9, font: bold, color: NAVY });
  page.drawText("Qty", { x: col.qty, y, size: 9, font: bold, color: NAVY });
  page.drawText("Revenue (no tax)", { x: col.revenue, y, size: 9, font: bold, color: NAVY });
  y -= 10;
  page.drawLine({ start: { x: 40, y }, end: { x: width - 40, y }, thickness: 1, color: LIGHT_LINE });
  y -= 20;

  for (const row of rows) {
    if (y < 380) break; // single-page cap, leaves room for the summary below
    page.drawText(row.name.slice(0, 38), { x: col.name, y, size: 9, font, color: NAVY });
    page.drawText(String(row.qty), { x: col.qty, y, size: 9, font, color: NAVY });
    page.drawText(`$${row.net.toFixed(2)}`, { x: col.revenue, y, size: 9, font, color: NAVY });
    y -= 16;
  }

  y -= 10;
  page.drawLine({ start: { x: 40, y: y + 14 }, end: { x: width - 40, y: y + 14 }, thickness: 1, color: NAVY });

  function summaryRow(label: string, value: string, yy: number, color?: ReturnType<typeof rgb>) {
    page.drawText(label, { x: 40, y: yy, size: 10, font: bold, color: NAVY });
    page.drawText(value, { x: col.profit, y: yy, size: 10, font: bold, color: color || NAVY });
  }
  summaryRow("Customers paid (includes sales tax):", `$${grandRevenue.toFixed(2)}`, y); y -= 18;
  summaryRow("Sales tax (6% MI) - goes to the state:", `-$${salesTaxOwed.toFixed(2)}`, y, EMBER); y -= 18;
  summaryRow("Revenue (without sales tax):", `$${salesBeforeTax.toFixed(2)}`, y); y -= 18;
  const partLines: [string, number][] = [["Tops", parts.topCents], ["Frames", parts.frameCents], ["Bags", parts.bagsCents], ["Design fee", parts.designCents], ["Cedar", parts.cedarCents + cedarExtra]];
  const partsTotal = partLines.reduce((s2, [, c]) => s2 + c, 0) / 100;
  for (const [label, cents] of partLines) {
    if (cents > 0) { page.drawText(`   ${label}`, { x: 40, y, size: 9, font, color: GRAY }); page.drawText(`-$${(cents / 100).toFixed(2)}`, { x: col.profit, y, size: 9, font, color: GRAY }); y -= 14; }
  }
  // Whatever is left so the lines above always add up to the total (can be a small credit).
  const otherCost = grandCost - partsTotal;
  if (Math.abs(otherCost) > 0.004) {
    page.drawText(otherCost >= 0 ? "   Other product costs" : "   Adjustment", { x: 40, y, size: 9, font, color: GRAY });
    page.drawText(`${otherCost >= 0 ? "-" : "+"}$${Math.abs(otherCost).toFixed(2)}`, { x: col.profit, y, size: 9, font, color: GRAY }); y -= 14;
  }
  if (yearlyPickets != null) { page.drawText(`   (Cedar uses your ${yearlyPickets} pickets used this year from the Pickets page.)`, { x: 40, y, size: 8, font, color: GRAY }); y -= 12; }
  summaryRow("Total costs:", `-$${grandCost.toFixed(2)}`, y, EMBER); y -= 18;
  summaryRow("What you actually made (profit):", `$${grandProfit.toFixed(2)}`, y, grandProfit >= 0 ? GREEN : EMBER); y -= 22;
  summaryRow("Sales tax owed (6% MI):", `$${salesTaxOwed.toFixed(2)}`, y, EMBER); y -= 18;
  summaryRow(`Michigan income tax (${michiganPercent}%):`, `$${michiganIncomeTaxOwed.toFixed(2)}`, y, EMBER); y -= 18;
  summaryRow(`Federal income tax set-aside (${federalPercent}%):`, `$${federalIncomeTaxOwed.toFixed(2)}`, y, EMBER); y -= 22;
  const keepAfterTax = grandProfit - michiganIncomeTaxOwed - federalIncomeTaxOwed;
  summaryRow("What you keep after sending in taxes:", `$${keepAfterTax.toFixed(2)}`, y, keepAfterTax >= 0 ? GREEN : EMBER); y -= 32;

  page.drawText(`Total items sold: ${grandQty}${byCustomer ? ` · Customers: ${rows.length}` : ""}`, { x: 40, y, size: 9, font, color: GRAY }); y -= 24;
  page.drawText("Sales tax and Michigan income tax use real statutory rates. Federal income tax is a", { x: 40, y, size: 8, font, color: GRAY }); y -= 11;
  page.drawText("planning estimate you control in Report Settings. Cost only reflects items with a cost", { x: 40, y, size: 8, font, color: GRAY }); y -= 11;
  page.drawText("entered in Products, or picket usage logged on planter orders. Confirm exact amounts with your tax preparer.", { x: 40, y, size: 8, font, color: GRAY });

  if (rows.length === 0) {
    page.drawText("No sales found for this period.", { x: 40, y: height - 160, size: 11, font, color: GRAY });
  }

  // Page 2: what was made each month (with quarter and year totals) when the period spans months.
  {
    const monthKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).format(new Date(iso)).slice(0, 7);
    const pickedAt = new Map<string, string>();
    (pickupEvents || []).forEach((ev: any) => { if (!pickedAt.has(ev.order_id) || ev.created_at < pickedAt.get(ev.order_id)!) pickedAt.set(ev.order_id, ev.created_at); });
    const byMonth = new Map<string, { orders: number; paid: number; exempt: number }>();
    for (const o of (ordersInRange || []) as any[]) {
      const at = pickedAt.get(o.id); if (!at) continue;
      const k = monthKey(at);
      const b = byMonth.get(k) || { orders: 0, paid: 0, exempt: 0 };
      b.orders++; b.paid += (o.price_cents || 0) / 100;
      byMonth.set(k, b);
    }
    for (const it of (itemRows || []) as any[]) {
      if (!it.tax_exempt) continue;
      const at = pickedAt.get(it.order_id); if (!at) continue;
      const b = byMonth.get(monthKey(at)); if (b) b.exempt += ((it.unit_price_cents || 0) * (it.quantity || 1)) / 100;
    }
    const keys = Array.from(byMonth.keys()).sort();
    if (keys.length > 1) {
      const MN = ["January","February","March","April","May","June","July","August","September","October","November","December"];
      const net = (b: { paid: number; exempt: number }) => (b.paid - b.exempt) / (1 + SALES_TAX_RATE) + b.exempt;
      const money = (n: number) => `$${n.toFixed(2)}`;
      const rightAt = (text: string, x: number, yy: number, size: number, f = font, color = NAVY) => page.drawText(text, { x: x - f.widthOfTextAtSize(text, size), y: yy, size, font: f, color });
      let pg = doc.addPage([width, height]);
      pg.drawRectangle({ x: 0, y: height - 70, width, height: 70, color: NAVY });
      pg.drawText("Sunrise Wood Creations LLC", { x: 40, y: height - 35, size: 16, font: bold, color: WHITE });
      pg.drawText(`Sales by month  ·  ${range.label}`, { x: 40, y: height - 55, size: 10, font, color: WHITE });
      let yy = height - 100;
      const head = () => {
        pg.drawText("Month", { x: 40, y: yy, size: 10, font: bold, color: NAVY });
        rightAt("Orders", 300, yy, 10, bold); rightAt("Customers paid", 400, yy, 10, bold); rightAt("Sales (no tax)", width - 40, yy, 10, bold);
        yy -= 8; pg.drawLine({ start: { x: 40, y: yy }, end: { x: width - 40, y: yy }, thickness: 0.5, color: LIGHT_LINE }); yy -= 16;
      };
      head();
      const line = (label: string, b: { orders: number; paid: number; exempt: number }, strong: boolean) => {
        if (yy < 50) { pg = doc.addPage([width, height]); yy = height - 60; head(); }
        const f = strong ? bold : font;
        if (strong) pg.drawRectangle({ x: 40, y: yy - 4, width: width - 80, height: 16, color: rgb(0.93, 0.95, 0.97) });
        pg.drawText(label, { x: 44, y: yy, size: 10, font: f, color: NAVY });
        rightAt(String(b.orders), 300, yy, 10, f); rightAt(money(b.paid), 400, yy, 10, f); rightAt(money(net(b)), width - 44, yy, 10, f);
        yy -= 18;
      };
      const add = (a: { orders: number; paid: number; exempt: number }, b: { orders: number; paid: number; exempt: number }) => ({ orders: a.orders + b.orders, paid: a.paid + b.paid, exempt: a.exempt + b.exempt });
      const zero = () => ({ orders: 0, paid: 0, exempt: 0 });
      let yearAcc = zero(), qAcc = zero(), curYear = "", curQ = -1, all = zero();
      const flushQ = (label: string) => { line(label, qAcc, true); yearAcc = add(yearAcc, qAcc); qAcc = zero(); };
      for (let i = 0; i < keys.length; i++) {
        const [yr, mo] = keys[i].split("-").map(Number);
        const q = Math.floor((mo - 1) / 3);
        if (curYear && (yr !== Number(curYear) || q !== curQ)) {
          flushQ(`Q${curQ + 1} ${curYear} total`);
          if (yr !== Number(curYear)) { line(`${curYear} total`, yearAcc, true); yearAcc = zero(); yy -= 6; }
        }
        curYear = String(yr); curQ = q;
        const b = byMonth.get(keys[i])!;
        line(`${MN[mo - 1]} ${yr}`, b, false);
        qAcc = add(qAcc, b); all = add(all, b);
      }
      flushQ(`Q${curQ + 1} ${curYear} total`);
      line(`${curYear} total`, yearAcc, true);
      if (new Set(keys.map(k => k.slice(0, 4))).size > 1) { yy -= 6; line("All years", all, true); }
    }
  }

  const bytes = await doc.save();

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="sales-by-${byCustomer ? "customer" : "item"}-${range.tag}.pdf"`
    }
  });
}
