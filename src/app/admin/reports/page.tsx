import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { easternMidnightUtc } from "@/lib/reportDates";
import { loadMonthlySales, type MonthRow } from "@/lib/monthlySales";
import { easternParts, getPeriodTotals, taxFigures as taxFiguresFor, loadSummarySections } from "@/lib/reportSummary";
import { createAdminClient } from "@/lib/supabase/admin";

const SALES_TAX_RATE = 0.06;

function parseYmd(v: string | undefined): { y: number; m: number; d: number } | null {
  const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
  if (!mm) return null;
  const y = Number(mm[1]), m = Number(mm[2]), d = Number(mm[3]);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { y, m, d };
}

function SummaryBox({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
      <div className="text-sm font-semibold text-[#1E3A5F]/60 uppercase tracking-wide mb-2 text-center">{label}</div>
      <div className={`text-3xl font-display text-center ${color || "text-[#1E3A5F]"}`}>{value}</div>
    </div>
  );
}

function MonthlyTable({ title, rows }: { title: string; rows: MonthRow[] }) {
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <div className="mb-10">
      <h2 className="font-display text-2xl sm:text-3xl text-[#1E3A5F] text-center border-b border-[#1E3A5F]/15 pb-2 mb-4">{title}</h2>
      <div className="overflow-x-auto bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm">
        <table className="w-full text-base">
          <thead>
            <tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
              <th className="text-left px-4 py-3">Month</th>
              <th className="text-right px-4 py-3">Orders</th>
              <th className="text-right px-4 py-3">Customers paid</th>
              <th className="text-right px-4 py-3">Sales tax</th>
              <th className="text-right px-4 py-3">Sales (no tax)</th>
              <th className="text-right px-4 py-3">Profit</th>
              <th className="text-left px-4 py-3">Download PDF</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={`border-t border-[#1E3A5F]/10 ${r.kind === "year" ? "bg-[#1E3A5F]/10 font-bold" : r.kind === "quarter" ? "bg-[#1E3A5F]/5 font-semibold" : ""}`}>
                <td className="px-4 py-2.5 text-[#1E3A5F]">{r.label}</td>
                <td className="px-4 py-2.5 text-right text-[#1E3A5F]/70">{r.orders}</td>
                <td className="px-4 py-2.5 text-right text-[#1E3A5F]/70">{money(r.paid)}</td>
                <td className="px-4 py-2.5 text-right text-ember">{money(r.tax)}</td>
                <td className="px-4 py-2.5 text-right text-[#1E3A5F]">{money(r.sales)}</td>
                <td className={`px-4 py-2.5 text-right ${r.profit >= 0 ? "text-sage" : "text-ember"}`}>{money(r.profit)}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                  {r.orders > 0 ? (
                    <>
                      <a href={`/api/reports/sales-by-item?period=custom&from=${r.from}&to=${r.to}`} className="font-semibold text-[#1E3A5F] underline mr-3">Sales</a>
                      <a href={`/api/reports/sales-by-item?groupBy=customer&period=custom&from=${r.from}&to=${r.to}`} className="font-semibold text-[#1E3A5F] underline mr-3">By customer</a>
                      <a href={`/api/reports/gross-sales?period=custom&from=${r.from}&to=${r.to}`} className="font-semibold text-[#1E3A5F] underline">Gross</a>
                    </>
                  ) : <span className="text-[#1E3A5F]/30">no sales</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[#1E3A5F]/50 mt-2">Profit = sales minus the cost on that month's orders. The cedar from your whole-year pickets total is spread over the months by how much was sold in each.</p>
    </div>
  );
}

function PeriodBoxes({ title, totals, tax, picketsLabel, michiganPercent, federalPercent, note }: {
  title: string;
  totals: { revenue: number; exempt: number; profit: number; picketsUsed: number; materialsCost: number };
  tax: { salesTax: number; michiganTax: number; federalTax: number; takeHome: number };
  picketsLabel: string; michiganPercent: number; federalPercent: number; note?: string;
}) {
  return (
    <div className="mb-10">
      <h2 className="font-display text-2xl sm:text-3xl text-[#1E3A5F] text-center border-b border-[#1E3A5F]/15 pb-2 mb-4">{title}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <SummaryBox label="Revenue (without sales tax)" value={`$${(totals.revenue - tax.salesTax).toFixed(2)}`} />
        <SummaryBox label="What you actually made (profit)" value={`$${totals.profit.toFixed(2)}`} color={totals.profit >= 0 ? "text-sage" : "text-ember"} />
        <SummaryBox label={picketsLabel} value={`${totals.picketsUsed}`} />
        <SummaryBox label="Materials & parts cost" value={`-$${totals.materialsCost.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Sales tax owed (6% MI)" value={`$${tax.salesTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Michigan income tax (${michiganPercent}%)`} value={`$${tax.michiganTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label={`Federal income tax (${federalPercent}%)`} value={`$${tax.federalTax.toFixed(2)}`} color="text-ember" />
        <SummaryBox label="Take-home (after all tax)" value={`$${tax.takeHome.toFixed(2)}`} color={tax.takeHome >= 0 ? "text-sage" : "text-ember"} />
      </div>
      {note && <p className="text-sm text-ember mt-2 text-center">{note}</p>}
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: { from?: string; to?: string } }) {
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

  // Optional custom dates (?from=YYYY-MM-DD&to=YYYY-MM-DD), both days included.
  const fromP = parseYmd(searchParams?.from), toP = parseYmd(searchParams?.to);
  let customError = "";
  let customRange: { start: Date; end: Date } | null = null;
  if (searchParams?.from || searchParams?.to) {
    if (!fromP || !toP) customError = "Pick both a start date and an end date.";
    else if (Date.UTC(toP.y, toP.m - 1, toP.d) < Date.UTC(fromP.y, fromP.m - 1, fromP.d)) customError = "The end date is before the start date.";
    else {
      const nextDay = new Date(Date.UTC(toP.y, toP.m - 1, toP.d) + 24 * 60 * 60 * 1000);
      customRange = {
        start: easternMidnightUtc(fromP.y, fromP.m, fromP.d),
        end: easternMidnightUtc(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate())
      };
    }
  }

  const [{ sections }, customTotals, monthsThisYear, monthsLastYear] = await Promise.all([
    loadSummarySections(supabase, now),
    customRange ? getPeriodTotals(supabase, customRange.start, customRange.end) : Promise.resolve(null),
    loadMonthlySales(supabase, year),
    loadMonthlySales(supabase, year - 1)
  ]);
  const taxFigures = (totals: { revenue: number; exempt: number; profit: number }) => taxFiguresFor(totals, michiganPercent, federalPercent);

  const customTax = customTotals ? taxFigures(customTotals) : null;
  const customQs = fromP && toP ? `period=custom&from=${searchParams.from}&to=${searchParams.to}` : "";
  const fmtYmd = (p: { y: number; m: number; d: number }) => new Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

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

      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Pick your own dates</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        Choose a start and end date (both days are included). You'll see the numbers below and can download the PDFs for those dates.
      </p>
      <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
        <form method="GET" className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-[#1E3A5F]/70">From
            <input type="date" name="from" defaultValue={searchParams?.from || ""} required className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]" />
          </label>
          <label className="text-xs text-[#1E3A5F]/70">To
            <input type="date" name="to" defaultValue={searchParams?.to || ""} required className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]" />
          </label>
          <input type="hidden" name="period" value="custom" />
          <button type="submit" className="bg-[#1E3A5F] text-white rounded-md px-4 py-2 text-sm font-semibold">Show these dates</button>
          <div className="basis-full flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-[#1E3A5F]/60">Or download a PDF for these dates:</span>
            <button type="submit" formAction="/api/reports/sales-by-item" name="groupBy" value="item" className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Sales by item</button>
            <button type="submit" formAction="/api/reports/sales-by-item" name="groupBy" value="customer" className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Sales by customer</button>
            <button type="submit" formAction="/api/reports/gross-sales" name="groupBy" value="order" className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Gross sales (every order)</button>
            <button type="submit" formAction="/api/reports/gross-sales" name="groupBy" value="customer" className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Gross sales by customer</button>
            <button type="submit" formAction="/api/reports/gross-sales" name="groupBy" value="item" className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Gross sales by item</button>
          </div>
          {(searchParams?.from || searchParams?.to) && (
            <a href="/admin/reports" className="text-xs text-[#1E3A5F]/60 underline py-2">Clear</a>
          )}
        </form>
        {customError && <p className="text-sm text-ember mt-3">{customError}</p>}
        {customTotals && customTax && fromP && toP && (
          <div className="mt-5">
            <h3 className="font-display text-xl text-[#1E3A5F] text-center mb-3">{fmtYmd(fromP)} to {fmtYmd(toP)}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
              <SummaryBox label="Revenue (without sales tax)" value={`$${(customTotals.revenue - taxFigures(customTotals).salesTax).toFixed(2)}`} />
              <SummaryBox label="What you actually made (profit)" value={`$${customTotals.profit.toFixed(2)}`} color={customTotals.profit >= 0 ? "text-sage" : "text-ember"} />
              <SummaryBox label="Pickets used (sold)" value={`${customTotals.picketsUsed}`} />
              <SummaryBox label="Materials & parts cost" value={`-$${customTotals.materialsCost.toFixed(2)}`} color="text-ember" />
              <SummaryBox label="Sales tax owed (6% MI)" value={`$${customTax.salesTax.toFixed(2)}`} color="text-ember" />
              <SummaryBox label={`Michigan income tax (${michiganPercent}%)`} value={`$${customTax.michiganTax.toFixed(2)}`} color="text-ember" />
              <SummaryBox label={`Federal income tax (${federalPercent}%)`} value={`$${customTax.federalTax.toFixed(2)}`} color="text-ember" />
              <SummaryBox label="Take-home (after all tax)" value={`$${customTax.takeHome.toFixed(2)}`} color={customTax.takeHome >= 0 ? "text-sage" : "text-ember"} />
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={`/api/reports/sales-by-item?${customQs}`} className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Download sales by item (PDF)</a>
              <a href={`/api/reports/sales-by-item?groupBy=customer&${customQs}`} className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Download sales by customer (PDF)</a>
              <a href={`/api/reports/gross-sales?${customQs}`} className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Download gross sales for taxes (PDF)</a>
              <a href={`/api/reports/gross-sales?groupBy=customer&${customQs}`} className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Gross sales by customer</a>
              <a href={`/api/reports/gross-sales?groupBy=item&${customQs}`} className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-cream">Gross sales by item</a>
            </div>
          </div>
        )}
      </div>

      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Gross sales for taxes (PDF)</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        What you took in with only the sales tax removed. No lumber, parts or other costs are taken out. Choose the dates and how to sort it.
      </p>
      <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
        <form method="GET" action="/api/reports/gross-sales" className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-[#1E3A5F]/70">Dates
            <select name="period" defaultValue="this_year" className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
              <option value="this_month">This month</option>
              <option value="this_quarter">This quarter</option>
              <option value="this_year">This year</option>
              <option value="lifetime">Lifetime</option>
              <option value="custom">My own dates (fill in below)</option>
            </select>
          </label>
          <label className="text-xs text-[#1E3A5F]/70">Sort by
            <select name="groupBy" defaultValue="order" className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
              <option value="order">Every order</option>
              <option value="customer">Customer</option>
              <option value="item">Item</option>
            </select>
          </label>
          <label className="text-xs text-[#1E3A5F]/70">From
            <input type="date" name="from" className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]" />
          </label>
          <label className="text-xs text-[#1E3A5F]/70">To
            <input type="date" name="to" className="block mt-1 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F]" />
          </label>
          <button type="submit" className="bg-[#1E3A5F] text-white rounded-md px-4 py-2 text-sm font-semibold">Download PDF</button>
        </form>
        <p className="text-xs text-[#1E3A5F]/50 mt-3">The From and To dates are only used when "Dates" is set to "My own dates".</p>
      </div>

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
        Each customer's sales, with sales tax taken out of revenue. The totals at the bottom still show costs and profit.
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

      <div className="mb-6 flex justify-center">
        <a href="/api/reports/summary" className="bg-[#1E3A5F] text-white rounded-md px-5 py-3 text-sm font-semibold">Download all these totals (PDF)</a>
      </div>
      <MonthlyTable title={`Sales by month (${year})`} rows={monthsThisYear} />
      <MonthlyTable title={`Sales by month (${year - 1})`} rows={monthsLastYear} />
      {sections.map((sec, i) => sec.totals ? (
        <PeriodBoxes key={i} title={sec.title} totals={sec.totals} tax={taxFigures(sec.totals)} picketsLabel={sec.picketsLabel} michiganPercent={michiganPercent} federalPercent={federalPercent} note={sec.note} />
      ) : (
        <div key={i} className="mb-8">
          <h2 className="font-display text-2xl sm:text-3xl text-[#1E3A5F] text-center border-b border-[#1E3A5F]/15 pb-2 mb-4">{sec.title}</h2>
          <p className="text-base text-[#1E3A5F]/40 text-center">Hasn't started yet.</p>
        </div>
      ))}

      <p className="text-xs text-[#1E3A5F]/40 mb-6">
        Sales tax and Michigan income tax use real statutory rates. Federal income tax is a planning estimate you
        control in Report Settings. Profit is after the 6% sales tax is taken out. Costs come from the top, frame, bags and design fee you enter on each cornhole order, the cost entered in Products, or picket usage
        logged on planter orders. Confirm exact amounts with your tax preparer.
      </p>
    </div>
  );
}
