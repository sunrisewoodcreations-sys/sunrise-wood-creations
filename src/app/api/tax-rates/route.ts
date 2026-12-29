import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Saves the income-tax set-aside rates for ONE year. Other years are never touched.
export async function PUT(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (p?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { year, michigan, federal } = await req.json().catch(() => ({}));
  const y = Number(year), mi = Number(michigan), fed = Number(federal);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return NextResponse.json({ error: "Enter a valid year." }, { status: 400 });
  if (![mi, fed].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return NextResponse.json({ error: "Rates must be between 0 and 100." }, { status: 400 });

  const { error } = await createAdminClient().from("tax_rates_by_year")
    .upsert({ year: y, michigan_percent: mi, federal_percent: fed, updated_at: new Date().toISOString() }, { onConflict: "year" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
