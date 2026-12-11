import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getYearlyCedar } from "@/lib/yearlyPickets";

const SALES_TAX_RATE = 0.06;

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

function easternParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === "year")?.value),
    month: Number(parts.find(p => p.type === "month")?.value)
  };
}

async function getPeriodTotals(supabase: ReturnType<typeof createClient>, start: Date | null, end: Date) {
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
    return { revenue: 0, cost: 0, profit: 0, materialsCost: 0, picketsUsed: 0, cedarCents: 0 };
  }

  const { data: orders } = await supabase
    .from("orders")
    .select("id, product_type, quantity, price_cents, material_cost_cents, pickets_used, products:product_id(cost_cents)")
    .in("id", orderIds);

  const { data: items } = await supabase
    .from("order_items")
    .select("order_id, product_type, quantity, unit_price_cents, material_cost_cents, pickets_used, products:product_id(cost_cents)")
    .in("order_id", orderIds);

  const orderIdsWithItems = new Set((items || []).map((it: any) => it.order_id));
  let materialsCostCents = 0;
  let picketsUsed = 0;

  let revenueCents = 0;
  let costCents = 0;
  let cedarCents = 0;

  (items || []).forEach((it: any) => {
    revenueCents += (it.unit_price_cents || 0) * (it.quantity || 1);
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
    cost: costCents / 100,
    // Profit excludes the 6% sales tax (prices are tax-inclusive)
    profit: (revenueCents / (1 + SALES_TAX_RATE) - costCents) / 100,
    materialsCost: materialsCostCents / 100,
    picketsUsed,
    cedarCents
  };
}

function SummaryBox({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
      <div className="text-xs text-[#1E3A5F]/50 uppercase tracking-wide mb-1">{label}</div>
      <div className={`text-2xl font-display ${color || "text-[#1E3A5F]"}`}>{value}</div>
    </div>
  );
}

export default async function ReportsPage() {
  const supabase = createClient();

  const { data: settings } = await supabase.from("report_settings").select("*").eq("id", 1).maybeSingle();
  const michiganPercent = Number(settings?.michigan_income_tax_percent) || 4.25;
  const federalPercent = Number(settings?.federal_income_tax_percent) || 15.3;

  const { year, month } = easternParts(new Date());
  const quarter = Math.floor((month - 1) / 3);
  const quarterLabel = `Q${quarter + 1} ${year}`;

  const quarterStart = easternMidnightUtc(year, quarter * 3 + 1, 1);
  const now = new Date();
  const yearStart = easternMidnightUtc(year, 1, 1);

  const [quarterTotals, yearTotals] = await Promise.all([
    getPeriodTotals(supabase, quarterStart, now),
    getPeriodTotals(supabase, yearStart, now)
  ]);

  // Whole-year picket total from the Pickets page: add the cedar not already on an order.
  let yearCedarExtra = 0;
  try {
    const yc = await getYearlyCedar(createAdminClient(), year, yearTotals.cedarCents);
    if (yc) yearCedarExtra = yc.extraCents / 100;
  } catch {}
  if (yearCedarExtra > 0) {
    yearTotals.cost += yearCedarExtra;
    yearTotals.profit -= yearCedarExtra;
    yearTotals.materialsCost += yearCedarExtra;
  }

  function taxFigures(totals: { revenue: number; profit: number }) {
    const salesTax = totals.revenue - totals.revenue / (1 + SALES_TAX_RATE);
    const michiganTax = totals.profit > 0 ? totals.profit * (michiganPercent / 100) : 0;
    const federalTax = totals.profit > 0 ? totals.profit * (federalPercent / 100) : 0;
    const takeHome = totals.profit - michiganTax - federalTax;
    return { salesTax, michiganTax, federalTax, takeHome };
  }

  const quarterTax = taxFigures(quarterTotals);
  const yearTax = taxFigures(yearTotals);

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Reports</h1>
        <Link
          href="/admin/reports/year-over-year"
          className="border border-[#1E3A5F]/30 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold mr-2"
        >
          This year vs last year
        </Link>
        <Link
          href="/admin/report-settings"
          className="text-xs font-semibold text-[#1E3A5F] border border-[#1E3A5F]/20 rounded-md px-3 py-1.5 hover:bg-cream"
        >
          Report Settings →
        </Link>
      </div>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">
        Based on orders actually picked up, dated by when they were picked up — same rule used everywhere else.
      </p>

      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Sales by item (detailed PDF)</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        See how much of each item sold, and the same tax breakdown, for any custom time period.
      </p>

      <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
        <div className="flex flex-wrap gap-2">
          <a href="/api/reports/sales-by-item?period=today" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Today</a>
          <a href="/api/reports/sales-by-item?period=this_week" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This week</a>
          <a href="/api/reports/sales-by-item?period=this_month" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This month</a>
          <a href="/api/reports/sales-by-item?period=this_quarter" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This quarter</a>
          <a href="/api/reports/sales-by-item?period=this_year" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This year</a>
          <a href="/api/reports/sales-by-item?period=lifetime" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Lifetime</a>
        </div>
      </div>

      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Sales by customer (detailed PDF)</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        Each customer's sales, cost and profit, with sales tax taken out of revenue.
      </p>

      <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
        <div className="flex flex-wrap gap-2">
          <a href="/api/reports/sales-by-item?groupBy=customer&period=today" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Today</a>
          <a href="/api/reports/sales-by-item?groupBy=customer&period=this_week" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This week</a>
          <a href="/api/reports/sales-by-item?groupBy=customer&period=this_month" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This month</a>
          <a href="/api/reports/sales-by-item?groupBy=customer&period=this_quarter" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This quarter</a>
          <a href="/api/reports/sales-by-item?groupBy=customer&period=this_year" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">This year</a>
          <a href="/api/reports/sales-by-item?groupBy=customer&period=lifetime" className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Lifetime</a>
        </div>
      </div>

      <h2 className="text-sm font-semibold text-[#1E3A5F]/70 uppercase tracking-wide mb-2">{quarterLabel}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <SummaryBox label="Revenue (without sales tax)" value={`$${(quarterTotals.revenue / 1.06).toFixed(2)}`} />
        <SummaryBox label="What you actually made (profit)" value={`$${quarterTotals.profit.toFixed(2)}`} color={quarterTotals.profit >= 0 ? "text-sage" : "text-ember"} />
        <SummaryBox label="Pickets used (sold)" value={`${quarterTotals.picketsUsed}`} />
        <SummaryBox label="Materials & parts cost" value={`-$${quarterTotals.materialsCost.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Sales tax owed (6% MI)" value={`$${quarterTax.salesTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Michigan income tax (${michiganPercent}%)`} value={`$${quarterTax.michiganTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Federal income tax (${federalPercent}%)`} value={`$${quarterTax.federalTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Take-home (after all tax)" value={`$${quarterTax.takeHome.toFixed(2)}`} color={quarterTax.takeHome >= 0 ? "text-sage" : "text-ember"} />
      </div>

      <h2 className="text-sm font-semibold text-[#1E3A5F]/70 uppercase tracking-wide mb-2">Year to date ({year})</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <SummaryBox label="Revenue (without sales tax)" value={`$${(yearTotals.revenue / 1.06).toFixed(2)}`} />
        <SummaryBox label="What you actually made (profit)" value={`$${yearTotals.profit.toFixed(2)}`} color={yearTotals.profit >= 0 ? "text-sage" : "text-ember"} />
        <SummaryBox label="Pickets used (sold)" value={`${yearTotals.picketsUsed}`} />
        <SummaryBox label="Materials & parts cost" value={`-$${yearTotals.materialsCost.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Sales tax owed (6% MI)" value={`$${yearTax.salesTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Michigan income tax (${michiganPercent}%)`} value={`$${yearTax.michiganTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Federal income tax (${federalPercent}%)`} value={`$${yearTax.federalTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Take-home (after all tax)" value={`$${yearTax.takeHome.toFixed(2)}`} color={yearTax.takeHome >= 0 ? "text-sage" : "text-ember"} />
      </div>

      <p className="text-xs text-[#1E3A5F]/40 mb-6">
        Sales tax and Michigan income tax use real statutory rates. Federal income tax is a planning estimate you
        control in Report Settings. Profit is after the 6% sales tax is taken out. Costs come from the top, frame, bags and design fee you enter on each cornhole order, the cost entered in Products, or picket usage
        logged on planter orders. Confirm exact amounts with your tax preparer.
      </p>
    </div>
  );
}
