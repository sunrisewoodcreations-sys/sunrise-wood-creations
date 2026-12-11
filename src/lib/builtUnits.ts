import { createAdminClient } from "@/lib/supabase/admin";
import { takePicketsFifo } from "@/lib/pickets";

type Admin = ReturnType<typeof createAdminClient>;
export type Line = { kind: "item" | "order"; id: string; product_id: string };

// A piece was just built: take its pickets out of inventory now (oldest pallet
// first) and remember what they cost. If there aren't enough pickets logged,
// the piece still counts, priced at the product's automatic cost, and a warning
// comes back so it can be shown.
// `picketsOverride` is the real number of pickets this piece used according to the
// cut list (the plan's share); without it the product's pickets-per-piece is used.
export async function recordBuiltUnit(admin: Admin, productId: string, picketsOverride?: number): Promise<{ id: string | null; costCents: number; pickets: number; warning?: string }> {
  const { data: product } = await admin.from("products").select("pickets_per_unit, cost_cents").eq("id", productId).maybeSingle();
  const per = picketsOverride != null ? picketsOverride : ((product as any)?.pickets_per_unit || 0);
  let costCents = (product as any)?.cost_cents || 0;
  let allocations: any[] = [];
  let warning: string | undefined;
  if (per > 0) {
    const r = await takePicketsFifo(admin, per);
    if (r.ok) { costCents = r.totalCostCents; allocations = r.allocations; }
    else warning = "Not enough pickets are logged, so none were taken out. Log your pallet and adjust the count.";
  }
  const { data, error } = await admin.from("built_units")
    .insert({ product_id: productId, cost_cents: costCents, pickets_used: allocations.length ? per : 0, allocations })
    .select("id").single();
  if (error) console.error("Recording built unit failed:", error.message);
  return { id: (data as any)?.id ?? null, costCents, pickets: allocations.length ? per : 0, warning };
}

// Adds a piece's pickets and cost to the order line, so the order page's
// "Pickets used" and the Reports' materials cost move as soon as a piece is set aside for it.
async function addCostToLine(admin: Admin, line: Line, cents: number, pickets = 0) {
  if (cents === 0 && pickets === 0) return;
  const table = line.kind === "item" ? "order_items" : "orders";
  const { data } = await admin.from(table).select("material_cost_cents, pickets_used, material_cost_planned").eq("id", line.id).maybeSingle();
  // A cost estimated from the cut list is replaced by the real cost of the first
  // piece built, then real costs add up from there.
  const planned = !!(data as any)?.material_cost_planned;
  await admin.from(table).update({
    material_cost_cents: (planned ? 0 : ((data as any)?.material_cost_cents || 0)) + cents,
    pickets_used: (planned ? 0 : ((data as any)?.pickets_used || 0)) + pickets,
    material_cost_planned: false
  }).eq("id", line.id);
}

// A specific built piece goes to a specific order line: its cost becomes that line's material cost.
export async function assignUnitToLine(admin: Admin, unit: { id: string | null; costCents: number; pickets?: number }, orderId: string, line: Line) {
  if (unit.id) {
    await admin.from("built_units").update({ order_id: orderId, order_item_id: line.kind === "item" ? line.id : null }).eq("id", unit.id);
  }
  await addCostToLine(admin, line, unit.costCents, unit.pickets || 0);
}

// `count` pieces come off the shelf for an order: the oldest unclaimed built
// pieces are used (their real pallet cost). Any piece with no record (stock
// that existed before this tracking) is priced at the product's automatic cost.
export async function claimShelfUnitsForLine(admin: Admin, orderId: string, line: Line, count: number) {
  if (count <= 0) return;
  const { data: units } = await admin.from("built_units").select("id, cost_cents, pickets_used")
    .eq("product_id", line.product_id).is("order_id", null).order("built_at", { ascending: true }).limit(count);
  let cents = 0;
  let pickets = 0;
  for (const u of (units || []) as any[]) {
    cents += u.cost_cents || 0;
    pickets += u.pickets_used || 0;
    await admin.from("built_units").update({ order_id: orderId, order_item_id: line.kind === "item" ? line.id : null }).eq("id", u.id);
  }
  const short = count - (units || []).length;
  if (short > 0) {
    const { data: product } = await admin.from("products").select("cost_cents, pickets_per_unit").eq("id", line.product_id).maybeSingle();
    cents += short * ((product as any)?.cost_cents || 0);
    pickets += short * ((product as any)?.pickets_per_unit || 0);
  }
  await addCostToLine(admin, line, cents, pickets);
}

// An order was deleted and its pieces go back on the shelf: they become
// unclaimed again, keeping their cost (the pickets stay used — the pieces exist).
export async function releaseUnitsFromOrder(admin: Admin, orderId: string) {
  await admin.from("built_units").update({ order_id: null, order_item_id: null }).eq("order_id", orderId);
}

// Stock was reduced on the Products page: remove that many pieces from the
// shelf (newest built first) and put their pickets back on the pallets they came
// from. Only pieces with a record can give pickets back; returns how many did.
export async function removeShelfUnits(admin: Admin, productId: string, count: number): Promise<number> {
  if (count <= 0) return 0;
  const { data: units } = await admin.from("built_units").select("id, allocations")
    .eq("product_id", productId).is("order_id", null).order("built_at", { ascending: false }).limit(count);
  let removed = 0;
  for (const u of (units || []) as any[]) {
    for (const a of (u.allocations || []) as { purchase_id: string; quantity: number }[]) {
      const { data: p } = await admin.from("picket_purchases").select("remaining_quantity, quantity").eq("id", a.purchase_id).maybeSingle();
      if (!p) continue; // that pallet was deleted
      const back = Math.min((p as any).quantity, (p as any).remaining_quantity + a.quantity);
      await admin.from("picket_purchases").update({ remaining_quantity: back }).eq("id", a.purchase_id);
    }
    await admin.from("built_units").delete().eq("id", u.id);
    removed++;
  }
  return removed;
}

// Undo one built piece that is sitting on the shelf: its pickets go back on the
// pallet(s) they came from, the piece is removed, and the product's shelf count
// goes down by one. Returns false if the piece is missing or already on an order.
export async function undoShelfUnit(admin: Admin, unitId: string): Promise<boolean> {
  const { data: u } = await admin.from("built_units").select("id, product_id, order_id, allocations").eq("id", unitId).maybeSingle();
  if (!u || (u as any).order_id) return false;
  for (const a of ((u as any).allocations || []) as { purchase_id: string; quantity: number }[]) {
    const { data: p } = await admin.from("picket_purchases").select("remaining_quantity, quantity").eq("id", a.purchase_id).maybeSingle();
    if (!p) continue; // that pallet was deleted
    const back = Math.min((p as any).quantity, (p as any).remaining_quantity + a.quantity);
    await admin.from("picket_purchases").update({ remaining_quantity: back }).eq("id", a.purchase_id);
  }
  await admin.from("built_units").delete().eq("id", unitId);
  if ((u as any).product_id) {
    const { data: prod } = await admin.from("products").select("stock_quantity").eq("id", (u as any).product_id).maybeSingle();
    const old = (prod as any)?.stock_quantity ?? 0;
    if (prod && old > 0) {
      await admin.from("products").update({ stock_quantity: old - 1 }).eq("id", (u as any).product_id);
      await admin.from("product_stock_adjustments").insert({
        product_id: (u as any).product_id, old_quantity: old, new_quantity: old - 1, reason: "Built piece removed from Pickets page"
      });
    }
  }
  return true;
}

// Deletes a built piece that is attached to an order and gives its pickets back to
// the pallet(s) they came from. The shelf count is not touched (it was never on the shelf).
export async function discardUnitsOfOrder(admin: Admin, orderId: string): Promise<number> {
  const { data: units } = await admin.from("built_units").select("id, allocations").eq("order_id", orderId);
  let n = 0;
  for (const u of (units || []) as any[]) {
    for (const a of (u.allocations || []) as { purchase_id: string; quantity: number }[]) {
      const { data: p } = await admin.from("picket_purchases").select("remaining_quantity, quantity").eq("id", a.purchase_id).maybeSingle();
      if (!p) continue;
      const back = Math.min((p as any).quantity, (p as any).remaining_quantity + a.quantity);
      await admin.from("picket_purchases").update({ remaining_quantity: back }).eq("id", a.purchase_id);
    }
    await admin.from("built_units").delete().eq("id", u.id);
    n++;
  }
  return n;
}

// Finds the order line a piece of this product belongs to (a line with that product,
// or the order itself for older single-product orders).
export async function findLineForProduct(admin: Admin, orderId: string, productId: string): Promise<Line | null> {
  const { data: it } = await admin.from("order_items").select("id").eq("order_id", orderId).eq("product_id", productId).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (it) return { kind: "item", id: (it as any).id, product_id: productId };
  const { data: o } = await admin.from("orders").select("id").eq("id", orderId).eq("product_id", productId).maybeSingle();
  if (o) return { kind: "order", id: (o as any).id, product_id: productId };
  return null;
}

// A piece built from pickets that were already taken off the pallets when its plan went
// on the Home Screen: records the piece with its share of those pickets and their cost.
export async function recordBuiltUnitFromPool(admin: Admin, productId: string, slice: { allocations: { purchase_id: string; quantity: number }[]; costCents: number }, pickets: number): Promise<{ id: string | null; costCents: number; pickets: number }> {
  const { data, error } = await admin.from("built_units")
    .insert({ product_id: productId, cost_cents: slice.costCents, pickets_used: pickets, allocations: slice.allocations })
    .select("id").single();
  if (error) console.error("Recording built unit failed:", error.message);
  return { id: (data as any)?.id ?? null, costCents: slice.costCents, pickets };
}
