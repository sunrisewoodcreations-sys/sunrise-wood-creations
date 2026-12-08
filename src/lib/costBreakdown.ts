// Adds up what the cornhole parts cost (top, frame, bags, design fee) across
// order lines, so reports can show where the cost comes from. Orders that
// have no line items use their own columns.
export type CostParts = { topCents: number; frameCents: number; bagsCents: number; designCents: number; cedarCents: number };

export function sumCostParts(itemRows: any[], ordersInRange: any[]): CostParts {
  const withItems = new Set((itemRows || []).map(it => it.order_id));
  const lines = [...(itemRows || []), ...(ordersInRange || []).filter(o => !withItems.has(o.id))];
  const sum = (k: string) => lines.reduce((s, l) => s + (l[k] || 0), 0);
  // Planter boxes are built from cedar: their cost (picket usage, or the
  // product's default cost) is shown as Cedar rather than "other".
  const cedar = lines.filter(l => l.product_type === "planter").reduce((s2, l) => {
    const c = l.material_cost_cents != null ? l.material_cost_cents : (l.products?.cost_cents || 0) * (l.quantity || 1);
    return s2 + c;
  }, 0);
  return { topCents: sum("top_cost_cents"), frameCents: sum("frame_cost_cents"), bagsCents: sum("bags_cost_cents"), designCents: sum("design_cost_cents"), cedarCents: cedar };
}
