import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { optimizeByMaterial, mergeParts, type BOMPart } from "@/lib/cutlistOptimizer";
import { applyPlannedCosts } from "@/lib/plannedCost";
import { discardUnitsOfOrder } from "@/lib/builtUnits";
import { checkPicketLowAlert, syncProductCosts } from "@/lib/picketCost";

const BOARD_LENGTH = 71; // same defaults as the Cut List Generator page
const KERF = 0.125;

// Regenerates the cut list for ONE existing order (including old, finished ones) and
// puts it on the Home Screen. Pieces added from there only update this order's pickets
// and cost: no shelf stock change, no status change, no customer email.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const admin = createAdminClient();
  const { data: order } = await admin.from("orders").select("id, title, product_id, product_type, quantity, order_number, order_year, profiles:customer_id(full_name)").eq("id", params.id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  const customerName = (order as any).profiles?.full_name || undefined;

  const { data: products } = await admin.from("products").select("id, name, product_type").eq("product_type", "planter");
  const planters = (products || []) as any[];
  const byId = new Map(planters.map(p => [p.id, p]));
  const byName = new Map(planters.map(p => [String(p.name).trim().toLowerCase(), p]));

  // The planter lines of this order (matching by product, or by name for lines typed in by hand / imported).
  const lines: { productId: string; name: string; quantity: number }[] = [];
  const { data: itemRows } = await admin.from("order_items").select("id, product_id, title, quantity, product_type").eq("order_id", order.id);
  for (const it of (itemRows || []) as any[]) {
    const prod = (it.product_id && byId.get(it.product_id)) || byName.get(String(it.title || "").trim().toLowerCase());
    if (!prod) continue;
    if (it.product_id !== prod.id) await admin.from("order_items").update({ product_id: prod.id, product_type: "planter" }).eq("id", it.id);
    lines.push({ productId: prod.id, name: prod.name, quantity: it.quantity || 1 });
  }
  if (lines.length === 0 && (order as any).product_id && byId.has((order as any).product_id)) {
    const prod = byId.get((order as any).product_id);
    lines.push({ productId: prod.id, name: prod.name, quantity: (order as any).quantity || 1 });
  }
  if (lines.length === 0) return NextResponse.json({ error: "This order has no planter boxes that match a product with a parts list." }, { status: 400 });

  const { data: bom } = await admin.from("product_bom_parts").select("*").in("product_id", Array.from(new Set(lines.map(l => l.productId))));
  const partsFor = (pid: string): BOMPart[] => ((bom || []) as any[]).filter(r => r.product_id === pid).map(r => ({
    partName: r.part_name, length: r.length_inches, finalLength: r.final_length_inches ?? undefined,
    quantityPerUnit: r.quantity_per_unit, materialType: r.material_type, isTrim: r.is_trim
  }));
  const missing = lines.filter(l => partsFor(l.productId).length === 0);
  if (missing.length > 0) return NextResponse.json({ error: `${missing[0].name} has no parts list yet. Add its parts on the Products page first.` }, { status: 400 });

  const partLists = lines.map(l => partsFor(l.productId).map(p => ({ ...p, quantityPerUnit: p.quantityPerUnit * l.quantity })));
  const merged = mergeParts(partLists);
  const label = `Order ${(order as any).order_year ?? ""}-${(order as any).order_number ?? ""} ${customerName || order.title}`.replace(/\s+/g, " ").trim();
  const items = lines.map(l => ({ productId: l.productId, name: l.name, quantity: l.quantity, orderId: order.id, customerName, orderTitle: order.title, historical: true }));
  const resultJson = {
    generatedKey: `order:${order.id}`,
    jobSig: items.map(i => `${i.orderId}:${i.productId}`),
    normalResults: optimizeByMaterial(merged.filter(p => !p.isTrim), BOARD_LENGTH, KERF),
    trimResults: optimizeByMaterial(merged.filter(p => p.isTrim), BOARD_LENGTH, KERF),
    label,
    inventory: { status: "pending", items }
  };

  // Clear what this order had before: pending plans made only for this order come off the
  // Home Screen, its old built pieces give their pickets back, and its pickets/cost start over.
  const { data: oldLists } = await admin.from("saved_cut_lists").select("id, result_json");
  for (const l of (oldLists || []) as any[]) {
    const inv = l.result_json?.inventory;
    if (inv?.status === "pending" && Array.isArray(inv.items) && inv.items.length > 0 && inv.items.every((i: any) => i.orderId === order.id)) {
      await admin.from("saved_cut_lists").update({ result_json: { ...l.result_json, inventory: { ...inv, status: "dismissed" } } }).eq("id", l.id);
    }
  }
  const pickedBack = await discardUnitsOfOrder(admin, order.id);
  await admin.from("order_items").update({ pickets_used: 0, material_cost_cents: 0, material_cost_planned: true }).eq("order_id", order.id).eq("product_type", "planter");
  await admin.from("orders").update({ pickets_used: 0, material_cost_cents: 0, material_cost_planned: true }).eq("id", order.id).eq("product_type", "planter");

  const { data: saved, error } = await admin.from("saved_cut_lists").insert({
    name: `${label} — ${new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" })}`,
    board_length: BOARD_LENGTH, kerf: KERF, result_json: resultJson
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  try { await applyPlannedCosts(admin, items, resultJson); } catch (e) { console.error("Planned cost failed:", e); }
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
  return NextResponse.json({ ok: true, id: saved?.id, piecesReturned: pickedBack });
}
