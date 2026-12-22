import { createAdminClient } from "@/lib/supabase/admin";

export type TaxRates = { michigan: number; federal: number };
export type TaxRateTable = { rows: Record<number, TaxRates>; fallback: TaxRates };

const DEFAULTS: TaxRates = { michigan: 4.25, federal: 15.3 };

/** All saved per-year rates, plus the old single setting as a last-resort fallback. */
export async function loadTaxRateTable(admin = createAdminClient()): Promise<TaxRateTable> {
  const [{ data: rows }, { data: settings }] = await Promise.all([
    admin.from("tax_rates_by_year").select("year, michigan_percent, federal_percent"),
    admin.from("report_settings").select("michigan_income_tax_percent, federal_income_tax_percent").eq("id", 1).maybeSingle()
  ]);
  const table: TaxRateTable = {
    rows: {},
    fallback: {
      michigan: Number(settings?.michigan_income_tax_percent) || DEFAULTS.michigan,
      federal: Number(settings?.federal_income_tax_percent) || DEFAULTS.federal
    }
  };
  (rows || []).forEach((r: any) => { table.rows[r.year] = { michigan: Number(r.michigan_percent), federal: Number(r.federal_percent) }; });
  return table;
}

/**
 * The rates that apply to a year. A year you've set uses its own numbers and nothing else can change them.
 * A year you haven't set yet borrows the most recent earlier year's numbers (shown as "inherited" in settings).
 */
export function ratesForYear(table: TaxRateTable, year: number): TaxRates & { inheritedFrom: number | null } {
  const own = table.rows[year];
  if (own) return { ...own, inheritedFrom: null };
  const earlier = Object.keys(table.rows).map(Number).filter(y => y < year).sort((a, b) => b - a)[0];
  if (earlier !== undefined) return { ...table.rows[earlier], inheritedFrom: earlier };
  return { ...table.fallback, inheritedFrom: null };
}
