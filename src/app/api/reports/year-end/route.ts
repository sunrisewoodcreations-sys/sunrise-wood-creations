import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildYearEndPdf, generateAndSendYearEnd, loadYearEnd } from "@/lib/yearEndReport";

async function requireAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  return p?.role === "admin" ? supabase : null;
}
const yearOf = (v: any) => { const y = Number(v); return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : new Date().getFullYear(); };

// Pull the year-end report any time (PDF).
export async function GET(req: NextRequest) {
  const supabase = await requireAdmin();
  if (!supabase) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const year = yearOf(req.nextUrl.searchParams.get("year"));
  const pdf = await buildYearEndPdf(await loadYearEnd(year, supabase));
  return new NextResponse(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="year-end-report-${year}.pdf"` } });
}

// Email it to you right now.
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const { year } = await req.json().catch(() => ({}));
  try {
    await generateAndSendYearEnd(yearOf(year), { force: true });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Couldn't send the report." }, { status: 500 });
  }
}
