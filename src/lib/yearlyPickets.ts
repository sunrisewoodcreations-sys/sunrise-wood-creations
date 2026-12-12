import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

// What N pickets cost, oldest pallet first, from the pallets you logged. This
// ignores how many are marked left in each pallet; it just prices the first N.
export async function costOfFirstPickets(admin: Admin, n: number): Promise<{ costCents: number; short: number }> {
  const { data } = await admin.from("picket_purchases").select("quantity, total_cost_cents, cost_per_picket_cents")
    .order("purchased_at", { ascending: true }).order("created_at", { ascending: true });
  let need = n, cents = 0;
  for (const p of data || []) {
    if (need <= 0) break;
    const take = Math.min(p.quantity || 0, need);
    const each = p.quantity > 0 ? p.total_cost_cents / p.quantity : p.cost_per_picket_cents;
    cents += take * each;
    need -= take;
  }
  return { costCents: Math.round(cents), short: Math.max(0, need) };
}

// The pickets you said you used for the year, priced. `extraCents` is the part
// not already counted on orders, so reports can add it without double counting.
export async function getYearlyCedar(admin: Admin, year: number, trackedCedarCents: number) {
  const { data } = await admin.from("yearly_picket_usage").select("pickets_used").eq("year", year).maybeSingle();
  const pickets = data?.pickets_used;
  if (pickets == null) return null;
  const { costCents: loggedCents, short } = await costOfFirstPickets(admin, pickets);
  // Pickets beyond the pallets you logged are priced at your average logged cost so the
  // report isn't silently low (the Pickets page still asks you to log the missing pallet).
  let costCents = loggedCents;
  if (short > 0) {
    const { data: all } = await admin.from("picket_purchases").select("quantity, total_cost_cents");
    const qty = (all || []).reduce((n: number, p: any) => n + (p.quantity || 0), 0);
    const cents = (all || []).reduce((n: number, p: any) => n + (p.total_cost_cents || 0), 0);
    if (qty > 0) costCents += Math.round(short * (cents / qty));
  }
  return { pickets, costCents, short, extraCents: Math.max(0, costCents - trackedCedarCents) };
}
