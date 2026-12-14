import { createClient } from "@/lib/supabase/server";
import { easternMidnightUtc } from "@/lib/reportDates";
import { getPeriodTotals } from "@/lib/reportSummary";
import { getYearlyCedar } from "@/lib/yearlyPickets";
import { createAdminClient } from "@/lib/supabase/admin";

const SALES_TAX_RATE = 0.06;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type MonthRow = { label: string; kind: "month" | "quarter" | "year"; orders: number; paid: number; tax: number; sales: number; profit: number; cost: number; pickets: number; michigan: number; federal: number; takeHome: number; from: string; to: string };

export type TaxPercents = { michigan: number; federal: number };

// Sales for each month of a year (money in dollars), with a subtotal after every quarter and a
// year total. "Sales" is what customers paid minus the sales tax (untaxed delivery fees stay in).
// Orders count in the month they were picked up, same as every other report.
export async function loadMonthlySales(supabase: ReturnType<typeof createClient>, year: number, pct: TaxPercents = { michigan: 4.25, federal: 15.3 }): Promise<MonthRow[]> {
  return (await loadMonthlySalesWithNote(supabase, year, pct)).rows;
}

export async function loadMonthlySalesWithNote(supabase: ReturnType<typeof createClient>, year: number, pct: TaxPercents): Promise<{ rows: MonthRow[]; note: string }> {
  const start = easternMidnightUtc(year, 1, 1), end = easternMidnightUtc(year + 1, 1, 1);
  const { data: events } = await supabase.from("order_status_history").select("order_id, created_at")
    .eq("status", "picked_up").gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
  const pickedAt = new Map<string, string>();
  (events || []).forEach((e: any) => { if (!pickedAt.has(e.order_id) || e.created_at < pickedAt.get(e.order_id)!) pickedAt.set(e.order_id, e.created_at); });
  const ids = Array.from(pickedAt.keys());

  const monthOf = (iso: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric" }).format(new Date(iso)));
  const buckets = Array.from({ length: 12 }, () => ({ orders: 0, paid: 0, exempt: 0 }));
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [{ data: orders }, { data: items }] = await Promise.all([
      supabase.from("orders").select("id, price_cents, is_demo").in("id", chunk),
      supabase.from("order_items").select("order_id, unit_price_cents, quantity").in("order_id", chunk).eq("tax_exempt", true)
    ]);
    const demo = new Set((orders || []).filter((o: any) => o.is_demo).map((o: any) => o.id));
    (orders || []).forEach((o: any) => {
      if (o.is_demo) return;
      const b = buckets[monthOf(pickedAt.get(o.id)!) - 1];
      b.orders++; b.paid += (o.price_cents || 0) / 100;
    });
    (items || []).forEach((it: any) => {
      if (demo.has(it.order_id)) return;
      buckets[monthOf(pickedAt.get(it.order_id)!) - 1].exempt += ((it.unit_price_cents || 0) * (it.quantity || 1)) / 100;
    });
  }

  // Costs for each month (what's recorded on the sold orders). The cedar you entered as a
  // whole-year picket total is spread over the months by how much was sold in each.
  const monthTotals = await Promise.all(Array.from({ length: 12 }, (_, m) =>
    getPeriodTotals(supabase, easternMidnightUtc(year, m + 1, 1), easternMidnightUtc(m === 11 ? year + 1 : year, m === 11 ? 1 : m + 2, 1))));
  const trackedCedarCents = monthTotals.reduce((n, t) => n + t.cedarCents, 0);
  let yearlyExtra = 0, yearlyPickets = 0, note = "";
  try {
    const yc = await getYearlyCedar(createAdminClient(), year, trackedCedarCents);
    if (yc) {
      yearlyExtra = yc.extraCents / 100; yearlyPickets = yc.pickets;
      if (yc.short > 0) note = `${yc.short} of your ${yc.pickets} pickets are more than the pallets you've logged, so they're priced at your average cost per picket.`;
    }
  } catch (e) { console.error("Yearly cedar failed:", e); }
  const salesOf = (b: { paid: number; exempt: number }) => (b.paid - b.exempt) / (1 + SALES_TAX_RATE) + b.exempt;
  const yearSales = buckets.reduce((n, b) => n + salesOf(b), 0);
  const costOfMonth = buckets.map((b, m) => monthTotals[m].cost + (yearSales > 0 ? yearlyExtra * (salesOf(b) / yearSales) : 0));
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (m: number) => new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  const mk = (label: string, kind: MonthRow["kind"], b: { orders: number; paid: number; exempt: number }, months: number[]): MonthRow => {
    const sales = salesOf(b);
    const cost = months.reduce((n, m) => n + costOfMonth[m], 0);
    const profit = sales - cost;
    const michigan = profit > 0 ? profit * (pct.michigan / 100) : 0;
    const federal = profit > 0 ? profit * (pct.federal / 100) : 0;
    let pickets = months.reduce((n, m) => n + monthTotals[m].picketsUsed, 0);
    if (kind === "year") pickets = Math.max(pickets, yearlyPickets);
    return { label, kind, orders: b.orders, paid: b.paid, tax: b.paid - sales, sales, profit, cost, pickets, michigan, federal, takeHome: profit - michigan - federal,
      from: `${year}-${pad(months[0] + 1)}-01`, to: `${year}-${pad(months[months.length - 1] + 1)}-${pad(lastDay(months[months.length - 1]))}` };
  };
  const sum = (arr: typeof buckets) => arr.reduce((a, b) => ({ orders: a.orders + b.orders, paid: a.paid + b.paid, exempt: a.exempt + b.exempt }), { orders: 0, paid: 0, exempt: 0 });
  const out: MonthRow[] = [];
  for (let q = 0; q < 4; q++) {
    for (let m = q * 3; m < q * 3 + 3; m++) out.push(mk(MONTHS[m], "month", buckets[m], [m]));
    out.push(mk(`Q${q + 1} total`, "quarter", sum(buckets.slice(q * 3, q * 3 + 3)), [q * 3, q * 3 + 1, q * 3 + 2]));
  }
  out.push(mk(`${year} total`, "year", sum(buckets), Array.from({ length: 12 }, (_, i) => i)));
  return { rows: out, note };
}
