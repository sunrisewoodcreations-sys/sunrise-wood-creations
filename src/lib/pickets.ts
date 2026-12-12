import { createAdminClient } from "@/lib/supabase/admin";
import { checkPicketLowAlert, syncProductCosts } from "@/lib/picketCost";

type ConsumeResult =
  | { ok: true; totalCostCents: number }
  | { ok: false; error: string };

// Consumes `quantityNeeded` pickets from inventory, oldest purchase first
// (FIFO), and returns the actual cost based on what was really paid for
// each one. If a pallet only has a few pickets left, it uses those at
// that pallet's price, then moves on to the next pallet for the rest —
// exactly like the "5 left on the old pallet, 3 from the new one" example.
// Also records exactly which pallet(s) the order drew from, so deleting
// that order later can add the exact right amount back to the exact
// right pallet.
export type TakeResult =
  | { ok: true; totalCostCents: number; allocations: { purchase_id: string; quantity: number }[] }
  | { ok: false; error: string };

// Takes pickets from the oldest pallet first and returns the exact cost and
// which pallet(s) they came from. Does not record anything about an order.
export async function takePicketsFifo(admin: ReturnType<typeof createAdminClient>, quantityNeeded: number): Promise<TakeResult> {
  if (quantityNeeded <= 0) return { ok: false, error: "Pickets used must be a positive number." };
  const { data: purchases, error } = await admin
    .from("picket_purchases")
    .select("id, remaining_quantity, cost_per_picket_cents, total_cost_cents, quantity")
    .gt("remaining_quantity", 0)
    .order("purchased_at", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) return { ok: false, error: error.message };
  const totalAvailable = (purchases || []).reduce((sum, p) => sum + p.remaining_quantity, 0);
  if (totalAvailable < quantityNeeded) {
    return { ok: false, error: `Only ${totalAvailable} pickets in inventory, but ${quantityNeeded} were used. Log a purchase first.` };
  }
  let remaining = quantityNeeded;
  let totalCostCents = 0;
  const allocations: { purchase_id: string; quantity: number }[] = [];
  const updates: { id: string; newRemaining: number }[] = [];
  for (const purchase of purchases || []) {
    if (remaining <= 0) break;
    const take = Math.min(purchase.remaining_quantity, remaining);
    // Exact price (pallet total ÷ pallet size) so a whole pallet adds up to what was paid.
    totalCostCents += take * (purchase.quantity > 0 ? purchase.total_cost_cents / purchase.quantity : purchase.cost_per_picket_cents);
    remaining -= take;
    updates.push({ id: purchase.id, newRemaining: purchase.remaining_quantity - take });
    allocations.push({ purchase_id: purchase.id, quantity: take });
  }
  for (const u of updates) {
    await admin.from("picket_purchases").update({ remaining_quantity: u.newRemaining }).eq("id", u.id);
  }
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
  return { ok: true, totalCostCents: Math.round(totalCostCents), allocations };
}

export async function consumePicketsFifo(
  admin: ReturnType<typeof createAdminClient>,
  quantityNeeded: number,
  orderId: string,
  orderItemId?: string
): Promise<ConsumeResult> {
  if (quantityNeeded <= 0) {
    return { ok: false, error: "Pickets used must be a positive number." };
  }

  const { data: purchases, error } = await admin
    .from("picket_purchases")
    .select("id, remaining_quantity, cost_per_picket_cents, total_cost_cents, quantity")
    .gt("remaining_quantity", 0)
    .order("purchased_at", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) return { ok: false, error: error.message };

  const totalAvailable = (purchases || []).reduce((sum, p) => sum + p.remaining_quantity, 0);
  if (totalAvailable < quantityNeeded) {
    return {
      ok: false,
      error: `Only ${totalAvailable} pickets in inventory, but ${quantityNeeded} were used. Log a purchase first.`
    };
  }

  let remaining = quantityNeeded;
  let totalCostCents = 0;
  const updates: { id: string; newRemaining: number }[] = [];
  const allocations: { purchase_id: string; quantity: number }[] = [];

  for (const purchase of purchases || []) {
    if (remaining <= 0) break;
    const takeFromThis = Math.min(purchase.remaining_quantity, remaining);
    // Exact price (pallet total ÷ pallet size), not the rounded-to-the-cent one,
    // so a whole pallet always adds up to exactly what was paid for it.
    totalCostCents += takeFromThis * (purchase.quantity > 0 ? purchase.total_cost_cents / purchase.quantity : purchase.cost_per_picket_cents);
    remaining -= takeFromThis;
    updates.push({ id: purchase.id, newRemaining: purchase.remaining_quantity - takeFromThis });
    allocations.push({ purchase_id: purchase.id, quantity: takeFromThis });
  }

  // Only write the updates once we know the whole allocation succeeded.
  for (const u of updates) {
    await admin.from("picket_purchases").update({ remaining_quantity: u.newRemaining }).eq("id", u.id);
  }

  if (allocations.length > 0) {
    const { error: allocError } = await admin.from("picket_usage_allocations").insert(
      allocations.map(a => ({
        order_id: orderId,
        order_item_id: orderItemId || null,
        purchase_id: a.purchase_id,
        quantity: a.quantity
      }))
    );
    if (allocError) {
      console.error("Couldn't record picket allocation (stock was still deducted, but a delete won't be able to restore it):", allocError.message);
    }
  }

  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
  totalCostCents = Math.round(totalCostCents);
  return { ok: true, totalCostCents };
}

// What `quantities` pickets would cost, oldest pallet first, WITHOUT taking
// them out of inventory. Each entry is costed after the ones before it, so a
// list of lines adds up to what taking them all in order would cost. Returns
// null when there aren't enough pickets logged to price them.
export async function estimatePicketCosts(admin: ReturnType<typeof createAdminClient>, quantities: number[]): Promise<number[] | null> {
  const { data: purchases, error } = await admin
    .from("picket_purchases")
    .select("remaining_quantity, total_cost_cents, quantity, cost_per_picket_cents")
    .gt("remaining_quantity", 0)
    .order("purchased_at", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) return null;
  const pallets = (purchases || []).map((p: any) => ({
    left: p.remaining_quantity as number,
    each: p.quantity > 0 ? p.total_cost_cents / p.quantity : p.cost_per_picket_cents
  }));
  const out: number[] = [];
  let i = 0;
  for (const q of quantities) {
    let need = q;
    let cents = 0;
    while (need > 0) {
      while (i < pallets.length && pallets[i].left <= 0) i++;
      if (i >= pallets.length) return null;
      const take = Math.min(pallets[i].left, need);
      cents += take * pallets[i].each;
      pallets[i].left -= take;
      need -= take;
    }
    out.push(Math.round(cents));
  }
  return out;
}

// ---- Pickets set aside for a plan on the Home Screen ----
// When a cut list is added to the Home Screen its pickets come off the pallets right
// away (they are cut up now). The plan keeps them as a "pool"; each piece that is later
// added to stock takes its share of the pool. Anything left in the pool goes back to the
// pallets if the plan is removed.
export type PicketAlloc = { purchase_id: string; quantity: number };

export async function sliceReservedPool(admin: ReturnType<typeof createAdminClient>, pool: PicketAlloc[], n: number): Promise<{ allocations: PicketAlloc[]; costCents: number; pool: PicketAlloc[] }> {
  const rest = pool.map(a => ({ ...a }));
  const allocations: PicketAlloc[] = [];
  let need = n;
  for (const a of rest) {
    if (need <= 0) break;
    const take = Math.min(a.quantity, need);
    if (take > 0) { allocations.push({ purchase_id: a.purchase_id, quantity: take }); a.quantity -= take; need -= take; }
  }
  const ids = Array.from(new Set(allocations.map(a => a.purchase_id)));
  const price: Record<string, number> = {};
  if (ids.length > 0) {
    const { data } = await admin.from("picket_purchases").select("id, quantity, total_cost_cents, cost_per_picket_cents").in("id", ids);
    (data || []).forEach((p: any) => { price[p.id] = p.quantity > 0 ? p.total_cost_cents / p.quantity : p.cost_per_picket_cents; });
  }
  const costCents = Math.round(allocations.reduce((s, a) => s + a.quantity * (price[a.purchase_id] || 0), 0));
  return { allocations, costCents, pool: rest.filter(a => a.quantity > 0) };
}

export async function releaseReservedPool(admin: ReturnType<typeof createAdminClient>, pool: PicketAlloc[] | undefined | null) {
  for (const a of pool || []) {
    const { data: p } = await admin.from("picket_purchases").select("remaining_quantity, quantity").eq("id", a.purchase_id).maybeSingle();
    if (!p) continue;
    await admin.from("picket_purchases").update({ remaining_quantity: Math.min((p as any).quantity, (p as any).remaining_quantity + a.quantity) }).eq("id", a.purchase_id);
  }
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
}

export async function availablePickets(admin: ReturnType<typeof createAdminClient>): Promise<number> {
  const { data } = await admin.from("picket_purchases").select("remaining_quantity");
  return (data || []).reduce((s: number, p: any) => s + (p.remaining_quantity || 0), 0);
}

// Gives pickets back to the pallets, newest pallet first (the reverse of how they were taken).
export async function returnPicketsNewestFirst(admin: ReturnType<typeof createAdminClient>, n: number) {
  let left = n;
  const { data } = await admin.from("picket_purchases").select("id, quantity, remaining_quantity")
    .order("purchased_at", { ascending: false }).order("created_at", { ascending: false });
  for (const p of (data || []) as any[]) {
    if (left <= 0) break;
    const room = p.quantity - p.remaining_quantity;
    if (room <= 0) continue;
    const give = Math.min(room, left);
    await admin.from("picket_purchases").update({ remaining_quantity: p.remaining_quantity + give }).eq("id", p.id);
    left -= give;
  }
  await syncProductCosts(admin);
  await checkPicketLowAlert(admin);
}
