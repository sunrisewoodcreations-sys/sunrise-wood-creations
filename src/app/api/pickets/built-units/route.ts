import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { undoShelfUnit } from "@/lib/builtUnits";
import { checkPicketLowAlert, syncProductCosts } from "@/lib/picketCost";

// Bulk-remove built pieces from the shelf: { ids: [...] } or { all: true }.
// Pickets go back on their pallets and each product's shelf count drops.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const admin = createAdminClient();
  let ids: string[] = [];
  if (body.all === true) {
    const { data } = await admin.from("built_units").select("id").is("order_id", null);
    ids = (data || []).map((r: any) => r.id);
  } else if (Array.isArray(body.ids)) {
    ids = body.ids.filter((x: any) => typeof x === "string");
  }
  let removed = 0;
  for (const id of ids) {
    if (await undoShelfUnit(admin, id)) removed++;
  }
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
  return NextResponse.json({ ok: true, removed });
}
