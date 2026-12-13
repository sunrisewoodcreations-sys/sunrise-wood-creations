import { createClient } from "@/lib/supabase/server";
import { easternMidnightUtc } from "@/lib/reportDates";

const SALES_TAX_RATE = 0.06;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type MonthRow = { label: string; kind: "month" | "quarter" | "year"; orders: number; paid: number; tax: number; sales: number };

// Sales for each month of a year (money in dollars), with a subtotal after every quarter and a
// year total. "Sales" is what customers paid minus the sales tax (untaxed delivery fees stay in).
// Orders count in the month they were picked up, same as every other report.
export async function loadMonthlySales(supabase: ReturnType<typeof createClient>, year: number): Promise<MonthRow[]> {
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

  const mk = (label: string, kind: MonthRow["kind"], b: { orders: number; paid: number; exempt: number }): MonthRow => {
    const sales = (b.paid - b.exempt) / (1 + SALES_TAX_RATE) + b.exempt;
    return { label, kind, orders: b.orders, paid: b.paid, tax: b.paid - sales, sales };
  };
  const sum = (arr: typeof buckets) => arr.reduce((a, b) => ({ orders: a.orders + b.orders, paid: a.paid + b.paid, exempt: a.exempt + b.exempt }), { orders: 0, paid: 0, exempt: 0 });
  const out: MonthRow[] = [];
  for (let q = 0; q < 4; q++) {
    for (let m = q * 3; m < q * 3 + 3; m++) out.push(mk(MONTHS[m], "month", buckets[m]));
    out.push(mk(`Q${q + 1} total`, "quarter", sum(buckets.slice(q * 3, q * 3 + 3))));
  }
  out.push(mk(`${year} total`, "year", sum(buckets)));
  return out;
}
