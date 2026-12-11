import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { planWaveImport, Parsed } from "@/lib/waveImport";
import { alreadyImported, existingInvoicesToRenumber, stepCustomers, stepFinish, stepOrders, stepRenumber } from "@/lib/waveImportRun";

// Importing is done in small steps (the page calls this over and over) so no
// single request runs long. Every step rebuilds the plan from the same files,
// so nothing sent by the browser is trusted beyond the raw file contents.
export const maxDuration = 60;

function isParsed(p: any): p is Parsed {
  return p && Array.isArray(p.headers) && Array.isArray(p.rows);
}

export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role, is_demo_account").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  if (profile?.is_demo_account) return NextResponse.json({ error: "The import is for real data, not the demo account." }, { status: 400 });

  const body = await req.json();
  const files = body?.files || {};
  for (const k of ["invoices", "items", "customers"]) {
    if (files[k] && !isParsed(files[k])) return NextResponse.json({ error: `Bad ${k} file` }, { status: 400 });
  }
  const plan = planWaveImport(files);
  if (plan.errors.length) return NextResponse.json({ error: plan.errors[0] }, { status: 400 });

  const action = String(body?.action || "");
  const offset = Math.max(0, Number(body?.offset) || 0);
  const limit = Math.min(20, Math.max(1, Number(body?.limit) || 5));

  try {
    if (action === "plan") {
      const admin = createAdminClient();
      const [renumber, done] = await Promise.all([existingInvoicesToRenumber(admin, plan), alreadyImported(admin)]);
      return NextResponse.json({ ok: true, renumber, alreadyImported: Array.from(done) });
    }
    if (action === "customers") return NextResponse.json({ ok: true, ...(await stepCustomers(plan, offset, limit)) });
    if (action === "renumber") {
      const r = await stepRenumber(plan);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      return NextResponse.json({ ok: true, moved: r.moved });
    }
    if (action === "orders") return NextResponse.json({ ok: true, ...(await stepOrders(plan, offset, limit)) });
    if (action === "finish") return NextResponse.json({ ok: true, ...(await stepFinish(plan)) });
    return NextResponse.json({ error: "Unknown step" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Import step failed" }, { status: 500 });
  }
}
