import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildQuarterlyPdf, loadQuarter, sendQuarterly } from "@/lib/quarterlyReport";

async function requireAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  return p?.role === "admin" ? supabase : null;
}
const pick = (y: any, q: any) => {
  const year = Number(y), quarter = Number(q);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 && [1, 2, 3, 4].includes(quarter) ? { year, quarter } : null;
};

// Pull any quarter's report again (PDF).
export async function GET(req: NextRequest) {
  const supabase = await requireAdmin();
  if (!supabase) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const p = pick(req.nextUrl.searchParams.get("year"), req.nextUrl.searchParams.get("quarter"));
  if (!p) return NextResponse.json({ error: "Pick a year and quarter." }, { status: 400 });
  const pdf = await buildQuarterlyPdf(await loadQuarter(p.year, p.quarter, supabase));
  return new NextResponse(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="quarterly-report-${p.year}-Q${p.quarter}.pdf"` } });
}

// Email it to you right now.
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const p = pick(body.year, body.quarter);
  if (!p) return NextResponse.json({ error: "Pick a year and quarter." }, { status: 400 });
  try {
    await sendQuarterly(p.year, p.quarter, { force: true });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Couldn't send the report." }, { status: 500 });
  }
}
