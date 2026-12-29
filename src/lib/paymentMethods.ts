import { createClient } from "@/lib/supabase/server";
import { easternMidnightUtc } from "@/lib/reportDates";

export const METHOD_LABEL: Record<string, string> = { cash: "Cash", card: "Card", check: "Check", venmo: "Venmo", zelle: "Zelle" };
const ORDER = ["cash", "card", "check", "venmo", "zelle", "none"];

export type MethodRow = { method: string; label: string; orders: number; payments: number; dollars: number; share: number };
export type MethodSummary = {
  year: number;
  rows: MethodRow[];
  totalOrders: number;       // sold orders (picked up this year, not demo)
  totalCollected: number;    // sum of recorded payments on those orders
  unpaidOrders: number;      // sold orders with money still owed
  unpaidDollars: number;
};

// How customers paid for the orders picked up in a year. Same basis as every other report: an order counts in the year it was
// picked up. An order paid in pieces (deposit by Venmo, rest in cash) counts once under each method it was paid with.
export async function loadPaymentMethodSummary(supabase: ReturnType<typeof createClient>, year: number): Promise<MethodSummary> {
  const start = easternMidnightUtc(year, 1, 1), end = easternMidnightUtc(year + 1, 1, 1);
  const { data: events } = await supabase.from("order_status_history").select("order_id")
    .eq("status", "picked_up").gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
  const ids = Array.from(new Set((events || []).map((e: any) => e.order_id as string)));

  const acc: Record<string, { orders: Set<string>; payments: number; cents: number }> = {};
  const bucket = (m: string) => (acc[m] ||= { orders: new Set(), payments: 0, cents: 0 });
  let totalOrders = 0, collected = 0, unpaidOrders = 0, unpaidCents = 0;

  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [{ data: orders }, { data: pays }] = await Promise.all([
      supabase.from("orders").select("id, price_cents, is_demo").in("id", chunk),
      supabase.from("order_payments").select("order_id, amount_cents, method").in("order_id", chunk)
    ]);
    const real = new Map((orders || []).filter((o: any) => !o.is_demo).map((o: any) => [o.id as string, (o.price_cents || 0) as number]));
    const paidBy = new Map<string, number>();
    (pays || []).forEach((p: any) => {
      if (!real.has(p.order_id)) return;
      const b = bucket(p.method || "none");
      b.orders.add(p.order_id); b.payments++; b.cents += p.amount_cents || 0;
      collected += p.amount_cents || 0;
      paidBy.set(p.order_id, (paidBy.get(p.order_id) || 0) + (p.amount_cents || 0));
    });
    real.forEach((price, id) => {
      totalOrders++;
      const owed = price - (paidBy.get(id) || 0);
      if (owed > 0) { unpaidOrders++; unpaidCents += owed; }
    });
  }

  const rows: MethodRow[] = Object.keys(acc).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map(m => ({
    method: m, label: m === "none" ? "Method not recorded" : METHOD_LABEL[m] || m,
    orders: acc[m].orders.size, payments: acc[m].payments, dollars: acc[m].cents / 100, share: collected > 0 ? acc[m].cents / collected : 0
  }));
  return { year, rows, totalOrders, totalCollected: collected / 100, unpaidOrders, unpaidDollars: unpaidCents / 100 };
}
