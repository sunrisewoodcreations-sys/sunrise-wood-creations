import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();

  if (adminProfile?.role !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const { frequency, michiganIncomeTaxPercent, federalIncomeTaxPercent, recipientEmail, yearEndEnabled } = await req.json();

  const validFrequencies = ["off", "daily", "weekly", "monthly", "quarterly", "yearly"];
  if (!validFrequencies.includes(frequency)) {
    return NextResponse.json({ error: "Invalid frequency" }, { status: 400 });
  }
  if (!recipientEmail?.trim()) {
    return NextResponse.json({ error: "Recipient email is required" }, { status: 400 });
  }

  const { error } = await supabase
    .from("report_settings")
    .update({
      frequency,
      // The income-tax percentages now live per year (tax_rates_by_year); only touched here if sent explicitly.
      ...(michiganIncomeTaxPercent !== undefined ? { michigan_income_tax_percent: Math.max(0, Math.min(100, Number(michiganIncomeTaxPercent) || 0)) } : {}),
      ...(federalIncomeTaxPercent !== undefined ? { federal_income_tax_percent: Math.max(0, Math.min(100, Number(federalIncomeTaxPercent) || 0)) } : {}),
      recipient_email: recipientEmail.trim(),
      ...(typeof yearEndEnabled === "boolean" ? { year_end_enabled: yearEndEnabled } : {})
    })
    .eq("id", 1);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
