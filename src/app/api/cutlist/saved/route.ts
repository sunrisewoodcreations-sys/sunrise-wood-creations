import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPlannedCosts } from "@/lib/plannedCost";
import { takePicketsFifo, availablePickets } from "@/lib/pickets";
import { buildPicketPlan, cedarBoardsNeeded } from "@/lib/picketPlan";

export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();

  if (adminProfile?.role !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const { name, boardLength, kerf, resultJson } = await req.json();
  if (!name?.trim() || !resultJson) {
    return NextResponse.json({ error: "Missing name or result data" }, { status: 400 });
  }

  // Auto-saved pending plans: don't create a duplicate if the same plan
  // (same name and same products/quantities) is still waiting.
  const inv = resultJson?.inventory;
  if (inv?.status === "pending") {
    const { data: existing } = await supabase.from("saved_cut_lists").select("id, result_json").eq("name", name.trim());
    const sig = JSON.stringify((inv.items || []).map((i: any) => [i.productId, i.quantity, i.orderId ?? null]));
    const dup = (existing || []).find((e: any) =>
      e.result_json?.inventory?.status === "pending" &&
      JSON.stringify((e.result_json.inventory.items || []).map((i: any) => [i.productId, i.quantity, i.orderId ?? null])) === sig);
    if (dup) return NextResponse.json({ ok: true, duplicate: true, id: dup.id });
  }

  // A plan going on the Home Screen: its pickets are already cut up, so they come off the
  // pallets now. Each piece added to stock later takes its share of what was set aside.
  const admin = createAdminClient();
  let totalBoards: number | null = null;
  let picketPlan: number[][] | null = null;
  if (inv?.status === "pending" && Array.isArray(inv.items) && inv.items.length > 0) {
    const { data: prods } = await admin.from("products").select("id, pickets_per_unit").in("id", Array.from(new Set(inv.items.map((i: any) => i.productId))));
    const per: Record<string, number> = {};
    (prods || []).forEach((p: any) => { per[p.id] = p.pickets_per_unit || 0; });
    picketPlan = buildPicketPlan(inv.items.map((i: any) => ({ productId: i.productId, quantity: i.quantity })), per, cedarBoardsNeeded(resultJson));
    if (picketPlan) {
      totalBoards = picketPlan.reduce((s, l) => s + l.reduce((a, n) => a + n, 0), 0);
      const have = await availablePickets(admin);
      if (totalBoards > have) {
        return NextResponse.json({ error: `This plan uses ${totalBoards} pickets but only ${have} are on your pallets. Log your pallet first.` }, { status: 400 });
      }
    }
  }
  const toSave = picketPlan ? { ...resultJson, inventory: { ...inv, picketPlan } } : resultJson;

  const { data: inserted, error } = await supabase.from("saved_cut_lists").insert({
    name: name.trim(),
    board_length: boardLength,
    kerf,
    result_json: toSave
  }).select("id").single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Real orders in this plan: put the pickets they really need (and their cost) on the order now.
  if (inv?.status === "pending" && Array.isArray(inv.items)) {
    try { await applyPlannedCosts(admin, inv.items, resultJson); } catch (err) { console.error("Planned picket cost failed:", err); }
  }

  if (totalBoards && totalBoards > 0 && inserted?.id) {
    const taken = await takePicketsFifo(admin, totalBoards);
    if (!taken.ok) {
      await admin.from("saved_cut_lists").delete().eq("id", inserted.id);
      return NextResponse.json({ error: taken.error }, { status: 400 });
    }
    await admin.from("saved_cut_lists").update({
      result_json: { ...toSave, inventory: { ...toSave.inventory, reserved: { pickets: totalBoards, pool: taken.allocations } } }
    }).eq("id", inserted.id);
  }

  return NextResponse.json({ ok: true, id: inserted?.id });
}
