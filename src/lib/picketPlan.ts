// Works out how many pickets each built planter really used, from the cut
// list, instead of always charging "pickets per planter" for each one.
//
// A cut list packs the parts for every planter in the plan onto as few
// boards as possible, so four 7-picket planters can need only 22 pickets
// in total. That real total is shared out across the planters (in whole
// pickets, adding up to exactly the total), and each planter then takes
// its share out of inventory, oldest pallet first, so the order's cost is
// what its pickets really cost.

type CutResult = { materialType?: string; totalBoards?: number };

// Cedar boards are the pickets. Adds up every cedar result in the plan
// (the main cuts and the trim cuts).
export function cedarBoardsNeeded(resultJson: any): number | null {
  const lists: CutResult[] = [...(resultJson?.normalResults || []), ...(resultJson?.trimResults || [])];
  const cedar = lists.filter(r => String(r?.materialType || "").trim().toLowerCase() === "cedar");
  if (cedar.length === 0) return null;
  return cedar.reduce((s, r) => s + (Number(r.totalBoards) || 0), 0);
}

// One entry per plan line, each a list with the pickets for every planter on
// that line. Returns null when there is nothing sensible to work from, so the
// caller falls back to the normal "pickets per planter".
export function buildPicketPlan(
  items: { productId: string; quantity: number }[],
  picketsPerUnit: Record<string, number>,
  totalBoards: number | null
): number[][] | null {
  if (!totalBoards || totalBoards <= 0) return null;
  const standalone = items.map(i => Math.max(0, (picketsPerUnit[i.productId] || 0)) * Math.max(0, i.quantity));
  const sum = standalone.reduce((s, n) => s + n, 0);
  if (sum <= 0) return null;

  // Share the real total across the lines in proportion to what each would use
  // alone, rounding so the lines add up to exactly the total.
  const raw = standalone.map(s => (totalBoards * s) / sum);
  const lineTotals = raw.map(Math.floor);
  let left = totalBoards - lineTotals.reduce((s, n) => s + n, 0);
  const byFraction = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).filter(x => standalone[x.i] > 0).sort((a, b) => b.f - a.f);
  for (let k = 0; left > 0 && byFraction.length > 0; k = (k + 1) % byFraction.length, left--) lineTotals[byFraction[k].i]++;

  // Within a line, split as evenly as possible (e.g. 22 over 4 → 6, 6, 5, 5).
  return items.map((it, i) => {
    const n = Math.max(0, it.quantity);
    if (n === 0) return [];
    const base = Math.floor(lineTotals[i] / n);
    const extra = lineTotals[i] % n;
    return Array.from({ length: n }, (_, u) => base + (u < extra ? 1 : 0));
  });
}
