import { createAdminClient } from "@/lib/supabase/admin";
import { estimatePicketCosts } from "@/lib/pickets";
import { buildPicketPlan, cedarBoardsNeeded } from "@/lib/picketPlan";

type Admin = ReturnType<typeof createAdminClient>;

// When a cut list is generated for real orders, work out how many pickets each
// order really needs (the cut list packs every planter onto as few boards as
// possible) and put that, and what those pickets cost, on the order line right
// away. Nothing comes out of inventory yet: that happens as each piece is built,
// and the real cost then replaces this estimate.
export async function applyPlannedCosts(admin: Admin, items: { productId: string; quantity: number; orderId?: string | null }[], resultJson: any): Promise<void> {
  if (!items.some(i => i.orderId)) return;
  const { data: prods } = await admin.from("products").select("id, pickets_per_unit").in("id", Array.from(new Set(items.map(i => i.productId))));
  const per: Record<string, number> = {};
  (prods || []).forEach((p: any) => { per[p.id] = p.pickets_per_unit || 0; });
  const plan = buildPicketPlan(items.map(i => ({ productId: i.productId, quantity: i.quantity })), per, cedarBoardsNeeded(resultJson));
  if (!plan) return;

  const lineTotals = plan.map(l => l.reduce((s, n) => s + n, 0));
  const costs = await estimatePicketCosts(admin, lineTotals);
  if (!costs) return; // not enough pickets logged to price them: leave the normal estimate

  for (let n = 0; n < items.length; n++) {
    const it = items[n];
    if (!it.orderId || lineTotals[n] <= 0) continue;
    const update = { pickets_used: lineTotals[n], material_cost_cents: costs[n], material_cost_planned: true };
    const { data: line } = await admin.from("order_items").select("id, material_cost_cents, material_cost_planned")
      .eq("order_id", it.orderId).eq("product_id", it.productId).order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (line) {
      // Never overwrite a real cost from pieces already built for this line.
      if ((line as any).material_cost_cents == null || (line as any).material_cost_planned) await admin.from("order_items").update(update).eq("id", (line as any).id);
      continue;
    }
    const { data: legacy } = await admin.from("orders").select("id, material_cost_cents, material_cost_planned").eq("id", it.orderId).eq("product_id", it.productId).maybeSingle();
    if (legacy && ((legacy as any).material_cost_cents == null || (legacy as any).material_cost_planned)) await admin.from("orders").update(update).eq("id", it.orderId);
  }
}
