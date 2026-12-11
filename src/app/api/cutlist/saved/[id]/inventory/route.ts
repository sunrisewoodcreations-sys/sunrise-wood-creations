import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markOldestWaitingOrderReady, giveBuiltUnitToOrder } from "@/lib/inventoryFulfillment";
import { recordBuiltUnit, recordBuiltUnitFromPool, assignUnitToLine, findLineForProduct } from "@/lib/builtUnits";
import { sliceReservedPool, releaseReservedPool } from "@/lib/pickets";
import { buildPicketPlan, cedarBoardsNeeded } from "@/lib/picketPlan";

type Item = { productId: string; name: string; quantity: number; added?: number; orderId?: string; historical?: boolean };

// POST { action: "add", productId }
//   Adds ONE unit of a product to stock (logged in product_stock_adjustments),
//   marks that line done, then marks the oldest waiting order for that product
//   Ready and emails the customer through the existing status route.
// POST { action: "dismiss" } → removes the whole plan from the Home Screen, no stock change.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { data: list } = await supabase
    .from("saved_cut_lists").select("id, name, result_json").eq("id", params.id).maybeSingle();
  if (!list) return NextResponse.json({ error: "Saved list not found" }, { status: 404 });
  const inv = list.result_json?.inventory;
  if (inv?.status !== "pending" || !Array.isArray(inv.items)) {
    return NextResponse.json({ error: "This one was already handled." }, { status: 409 });
  }

  if (body.action === "dismiss") {
    // Pickets that were set aside for pieces never added go back on the pallets.
    try { await releaseReservedPool(createAdminClient(), inv.reserved?.pool); } catch (e) { console.error("Releasing set-aside pickets failed:", e); }
    const { error } = await supabase.from("saved_cut_lists")
      .update({ result_json: { ...list.result_json, inventory: { ...inv, status: "dismissed", reserved: undefined } } }).eq("id", list.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const items: Item[] = inv.items;
  const idx = Number.isInteger(body.itemIndex) ? body.itemIndex : -1;
  const productId = idx >= 0 && items[idx] ? items[idx].productId : "";
  const quantity = 1; // always one unit at a time (each piece finishes separately)
  if (idx < 0 || !items[idx]) return NextResponse.json({ error: "That product isn't part of this plan." }, { status: 400 });
  if ((items[idx].added ?? 0) >= items[idx].quantity) {
    return NextResponse.json({ error: "All of those were already added." }, { status: 409 });
  }

  // How many pickets each piece really uses comes from the cut list: it packs every
  // planter in the plan onto as few boards as possible, so the real total can be
  // less than "pickets per planter" x quantity. Worked out once, then kept with the plan.
  const adminForPlan = createAdminClient();
  let picketPlan: number[][] | null = Array.isArray(inv.picketPlan) ? inv.picketPlan : null;
  if (!picketPlan) {
    try {
      const { data: prods } = await adminForPlan.from("products").select("id, pickets_per_unit").in("id", Array.from(new Set(items.map(i => i.productId))));
      const per: Record<string, number> = {};
      (prods || []).forEach((p: any) => { per[p.id] = p.pickets_per_unit || 0; });
      picketPlan = buildPicketPlan(items.map(i => ({ productId: i.productId, quantity: i.quantity })), per, cedarBoardsNeeded(list.result_json));
    } catch (err) { console.error("Picket plan failed, using pickets per planter:", err); }
  }
  const unitPickets: number | undefined = picketPlan?.[idx]?.[items[idx].added ?? 0];

  // Claim this line first so a double-tap can't add twice.
  const newItems = items.map((i, n) => n === idx ? { ...i, added: (i.added ?? 0) + 1 } : i);
  const allDone = newItems.every(i => (i.added ?? 0) >= i.quantity);
  // Pickets already set aside for this plan: this piece takes its share of them.
  let poolSlice: Awaited<ReturnType<typeof sliceReservedPool>> | null = null;
  let reservedNext = inv.reserved;
  if (inv.reserved && Array.isArray(inv.reserved.pool) && unitPickets != null) {
    poolSlice = await sliceReservedPool(adminForPlan, inv.reserved.pool, unitPickets);
    reservedNext = { ...inv.reserved, pool: poolSlice.pool };
  }
  const claimed = { ...list.result_json, inventory: { ...inv, items: newItems, ...(reservedNext ? { reserved: reservedNext } : {}), ...(picketPlan ? { picketPlan } : {}), status: allDone ? "added" : "pending", ...(allDone ? { addedAt: new Date().toISOString() } : {}) } };
  const { data: claimRows, error: claimErr } = await supabase
    .from("saved_cut_lists").update({ result_json: claimed }).eq("id", list.id)
    .eq("result_json->inventory->>status", "pending").select("id");
  if (claimErr || !claimRows || claimRows.length === 0) {
    return NextResponse.json({ error: "This one was already handled." }, { status: 409 });
  }

  const undo = () => supabase.from("saved_cut_lists").update({ result_json: list.result_json }).eq("id", list.id);
  const admin = createAdminClient();
  const target = items[idx].orderId;
  // The piece is built now: its pickets come out of inventory and it remembers its cost.
  let unit: { id: string | null; costCents: number; pickets?: number; warning?: string } = { id: null, costCents: 0 };
  try {
    unit = poolSlice && unitPickets != null
      ? await recordBuiltUnitFromPool(admin, productId, poolSlice, unitPickets)
      : await recordBuiltUnit(admin, productId, unitPickets);
  } catch (err) { console.error("Recording built piece failed:", err); }
  let order = null as { id: string; title: string; customerName: string | null } | null;
  let toOrder = false;

  try {
    if (target && items[idx].historical) {
      // An older order being re-costed: the piece's pickets and cost go on that order's
      // line. No shelf stock change, no status change and no customer email.
      const line = await findLineForProduct(admin, target, productId);
      if (line) { await assignUnitToLine(admin, unit, target, line); toOrder = true; }
    } else if (target) {
      // Built for a specific customer: it goes straight to THEIR order (shelf
      // stock doesn't change). Their order turns Ready once every piece is in.
      const r = await giveBuiltUnitToOrder(admin, target, productId, unit);
      toOrder = r.used;
      order = r.ready;
    }
  } catch (err) {
    console.error("Giving piece to order failed:", err);
  }

  if (!toOrder) {
    // Manual selection (or the order no longer needs it): add to shelf stock.
    const { data: product } = await supabase
      .from("products").select("stock_quantity, low_stock_threshold").eq("id", productId).maybeSingle();
    if (!product) { await undo(); return NextResponse.json({ error: "Product not found." }, { status: 404 }); }
    const oldQty = product.stock_quantity ?? 0;
    const newQty = oldQty + quantity;
    const patch: any = { stock_quantity: newQty };
    if (newQty > (product.low_stock_threshold ?? 0)) patch.low_stock_alert_sent = false;
    const { error: upErr } = await supabase.from("products").update(patch).eq("id", productId);
    if (upErr) { await undo(); return NextResponse.json({ error: upErr.message }, { status: 400 }); }
    await supabase.from("product_stock_adjustments").insert({
      product_id: productId, old_quantity: oldQty, new_quantity: newQty,
      reason: `Built from saved plan: ${list.name}`
    });
    try {
      order = await markOldestWaitingOrderReady(admin, productId);
    } catch (err) {
      console.error("Oldest-order fulfillment failed:", err);
    }
  }

  // Order became Ready → email the customer through the existing status route
  // (ready email with invoice + scheduling link). Forward the admin's session.
  let notified: { title: string; customerName: string | null; emailed: boolean } | null = null;
  if (order) {
    let emailed = false;
    try {
      const r = await fetch(`${req.nextUrl.origin}/api/orders/${order.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: req.headers.get("cookie") || "" },
        body: JSON.stringify({ status: "ready_for_pickup" })
      });
      emailed = r.ok;
    } catch (err) {
      console.error("Ready email trigger failed:", err);
    }
    notified = { title: order.title, customerName: order.customerName, emailed };
  }

  return NextResponse.json({ ok: true, notified, toOrder, toOrderName: toOrder ? (order?.customerName ?? null) : null, warning: unit.warning ?? null });
}
