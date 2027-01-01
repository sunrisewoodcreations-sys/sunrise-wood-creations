import { createClient } from "@/lib/supabase/server";
import ReportSettingsForm from "@/components/ReportSettingsForm";
import TaxRatesByYear from "@/components/TaxRatesByYear";
import { loadTaxRateTable, ratesForYear } from "@/lib/taxRates";
import { easternParts } from "@/lib/reportSummary";

export default async function ReportSettingsPage() {
  const supabase = createClient();

  const { data: settings } = await supabase.from("report_settings").select("*").eq("id", 1).maybeSingle();

  const table = await loadTaxRateTable();
  const thisYear = easternParts(new Date()).year;
  const years = Array.from(new Set([...Object.keys(table.rows).map(Number), thisYear, thisYear + 1])).sort((a, b) => b - a);
  const rows = years.map(y => { const r = ratesForYear(table, y); return { year: y, michigan: r.michigan, federal: r.federal, inheritedFrom: r.inheritedFrom }; });

  return (
    <div>
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Financial report settings</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">
        Get an automatic email showing sales, profit, sales tax owed, and a suggested income-tax set-aside — as often as you want.
      </p>

      <ReportSettingsForm
        initialFrequency={settings?.frequency || "off"}
        initialYearEnd={settings?.year_end_enabled !== false}
        initialEmail={settings?.recipient_email || "sunrisewoodcreations@gmail.com"}
      />

      <TaxRatesByYear rows={rows} />
    </div>
  );
}
