import { buildPicketPlan, cedarBoardsNeeded } from "../src/lib/picketPlan";
let failed = 0;
function eq(name: string, a: any, b: any) { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) { failed++; console.error("FAIL", name, JSON.stringify(a), "!=", JSON.stringify(b)); } else console.log("ok  ", name); }

// Four 7-picket planters that really need 22 pickets.
eq("4 planters, 22 pickets", buildPicketPlan([{ productId: "a", quantity: 4 }], { a: 7 }, 22), [[6, 6, 5, 5]]);
// One planter alone uses its normal count.
eq("1 planter, 7 pickets", buildPicketPlan([{ productId: "a", quantity: 1 }], { a: 7 }, 7), [[7]]);
// Mixed order: 3 of a (7) + 2 of b (8) = 37 alone, 35 together.
const mixed = buildPicketPlan([{ productId: "a", quantity: 3 }, { productId: "b", quantity: 2 }], { a: 7, b: 8 }, 35)!;
eq("mixed adds to 35", mixed.flat().reduce((s, n) => s + n, 0), 35);
eq("mixed shape", mixed.map(l => l.length), [3, 2]);
// Two orders in one plan: totals always add up exactly.
const two = buildPicketPlan([{ productId: "a", quantity: 1 }, { productId: "a", quantity: 2 }], { a: 7 }, 20)!;
eq("two lines add to 20", two.flat().reduce((s, n) => s + n, 0), 20);
// Nothing to work from.
eq("no boards", buildPicketPlan([{ productId: "a", quantity: 1 }], { a: 7 }, null), null);
eq("no pickets per unit", buildPicketPlan([{ productId: "a", quantity: 1 }], { a: 0 }, 5), null);
// Cedar total counts main and trim cuts, ignores other materials.
eq("cedar total", cedarBoardsNeeded({ normalResults: [{ materialType: "Cedar", totalBoards: 20 }, { materialType: "Pine", totalBoards: 3 }], trimResults: [{ materialType: "cedar", totalBoards: 2 }] }), 22);
eq("no cedar", cedarBoardsNeeded({ normalResults: [{ materialType: "Pine", totalBoards: 3 }] }), null);
if (failed) { console.error(failed + " failed"); process.exit(1); }
console.log("all passed");
