import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { undoShelfUnit } from "@/lib/builtUnits";
import { checkPicketLowAlert, syncProductCosts } from "@/lib/picketCost";

// Removes a built piece that is on the shelf and puts its pickets back on the pallet.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const admin = createAdminClient();
  const ok = await undoShelfUnit(admin, params.id);
  if (!ok) return NextResponse.json({ error: "Only pieces on the shelf can be removed." }, { status: 400 });
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
  return NextResponse.json({ ok: true });
}
