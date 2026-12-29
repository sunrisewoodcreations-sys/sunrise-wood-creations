import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getYearlyCedar } from "@/lib/yearlyPickets";
import { easternMidnightUtc } from "@/lib/reportDates";

const SALES_TAX_RATE = 0.06;

export function easternParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === "year")?.value),
    month: Number(parts.find(p => p.type === "month")?.value)
  };
}

export type PeriodTotals = { revenue: number; exempt: number; cost: number; profit: number; materialsCost: number; picketsUsed: number; cedarCents: number };

export function taxFigures(totals: { revenue: number; exempt: number; profit: number }, michiganPercent: number, federalPercent: number) {
  const salesTax = (totals.revenue - totals.exempt) - (totals.revenue - totals.exempt) / (1 + SALES_TAX_RATE);
  const michiganTax = totals.profit > 0 ? totals.profit * (michiganPercent / 100) : 0;
  const federalTax = totals.profit > 0 ? totals.profit * (federalPercent / 100) : 0;
  const takeHome = totals.profit - michiganTax - federalTax;
  return { salesTax, michiganTax, federalTax, takeHome };
}

export async function getPeriodTotals(supabase: ReturnType<typeof createClient>, start: Date | null, end: Date) {
  let pickupQuery = supabase
    .from("order_status_history")
    .select("order_id, created_at")
    .eq("status", "picked_up")
    .lt("created_at", end.toISOString());
  if (start) pickupQuery = pickupQuery.gte("created_at", start.toISOString());

  const { data: pickupEvents } = await pickupQuery;
  const orderIds: string[] = [];
  const seen = new Set<string>();
  (pickupEvents || []).forEach((ev: any) => {
    if (!seen.has(ev.order_id)) { seen.add(ev.order_id); orderIds.push(ev.order_id); }
  });

  if (orderIds.length === 0) {
    return { revenue: 0, exempt: 0, cost: 0, profit: 0, materialsCost: 0, picketsUsed: 0, cedarCents: 0 };
  }

  const { data: orders } = await supabase
    .from("orders")
    .select("id, product_type, quantity, price_cents, material_cost_cents, pickets_used, products:product_id(cost_cents)")
    .in("id", orderIds);

  const { data: items } = await supabase
    .from("order_items")
    .select("order_id, product_type, quantity, unit_price_cents, tax_exempt, material_cost_cents, pickets_used, products:product_id(cost_cents)")
    .in("order_id", orderIds);

  const orderIdsWithItems = new Set((items || []).map((it: any) => it.order_id));
  let materialsCostCents = 0;
  let picketsUsed = 0;

  let revenueCents = 0;
  let exemptCents = 0; // untaxed lines (e.g. delivery fees)
  let costCents = 0;
  let cedarCents = 0;

  (items || []).forEach((it: any) => {
    revenueCents += (it.unit_price_cents || 0) * (it.quantity || 1);
    if (it.tax_exempt) exemptCents += (it.unit_price_cents || 0) * (it.quantity || 1);
    picketsUsed += it.pickets_used || 0;
    if (it.material_cost_cents != null) {
      costCents += it.material_cost_cents;
      materialsCostCents += it.material_cost_cents;
      if (it.product_type === "planter") cedarCents += it.material_cost_cents;
    } else {
      costCents += (it.products?.cost_cents || 0) * (it.quantity || 1);
    }
  });

  (orders || []).forEach((o: any) => {
    if (orderIdsWithItems.has(o.id)) return;
    revenueCents += o.price_cents || 0;
    picketsUsed += o.pickets_used || 0;
    if (o.material_cost_cents != null) {
      costCents += o.material_cost_cents;
      materialsCostCents += o.material_cost_cents;
      if (o.product_type === "planter") cedarCents += o.material_cost_cents;
    } else {
      costCents += (o.products?.cost_cents || 0) * (o.quantity || 1);
    }
  });

  return {
    revenue: revenueCents / 100,
    exempt: exemptCents / 100,
    cost: costCents / 100,
    // Profit excludes the 6% sales tax (prices are tax-inclusive, except untaxed lines)
    profit: ((revenueCents - exemptCents) / (1 + SALES_TAX_RATE) + exemptCents - costCents) / 100,
    // Everything that counts as cost (so it always matches the profit math)
    materialsCost: costCents / 100,
    picketsUsed,
    cedarCents
  };
}


export type SummarySection = { title: string; year: number; picketsLabel: string; totals: PeriodTotals | null; note?: string };

// Year to date, Q1..Q4 of this year and last year: the same numbers the Reports page shows.
export async function loadSummarySections(supabase: ReturnType<typeof createClient>, now = new Date()): Promise<{ year: number; sections: SummarySection[] }> {
  const { year } = easternParts(now);
  const yearStart = easternMidnightUtc(year, 1, 1);
  const qStarts = [0, 1, 2, 3].map(q => easternMidnightUtc(year, q * 3 + 1, 1));
  const qEnds = [0, 1, 2, 3].map(q => (q === 3 ? easternMidnightUtc(year + 1, 1, 1) : easternMidnightUtc(year, (q + 1) * 3 + 1, 1)));
  const lastYearStart = easternMidnightUtc(year - 1, 1, 1);
  const [quarters, yearTotals, lastYearTotals] = await Promise.all([
    Promise.all(qStarts.map((st, i) => (st > now ? Promise.resolve(null) : getPeriodTotals(supabase, st, qEnds[i])))),
    getPeriodTotals(supabase, yearStart, now),
    getPeriodTotals(supabase, lastYearStart, yearStart)
  ]);

  // The whole-year picket total from the Pickets page: its cost and pickets, beyond what sold orders already show.
  async function addYearly(totals: PeriodTotals, y: number): Promise<string> {
    try {
      const yc = await getYearlyCedar(createAdminClient(), y, totals.cedarCents);
      if (!yc) return "";
      const extra = yc.extraCents / 100;
      totals.cost += extra; totals.profit -= extra; totals.materialsCost += extra;
      totals.picketsUsed = Math.max(totals.picketsUsed, yc.pickets);
      return yc.short > 0 ? `${yc.short} of your ${yc.pickets} pickets are more than the pallets you've logged, so they're priced at your average cost per picket.` : "";
    } catch (e) { console.error("Yearly pickets failed:", e); return ""; }
  }
  const yearNote = await addYearly(yearTotals, year);
  const lastNote = await addYearly(lastYearTotals, year - 1);

  return {
    year,
    sections: [
      { title: `Year to date (${year})`, year, picketsLabel: "Pickets used (year)", totals: yearTotals, note: yearNote },
      ...quarters.map((q, i) => ({ title: `Q${i + 1} ${year}`, year, picketsLabel: "Pickets on sold orders", totals: q })),
      { title: `Last year (${year - 1})`, year: year - 1, picketsLabel: "Pickets used", totals: lastYearTotals, note: lastNote }
    ]
  };
}
