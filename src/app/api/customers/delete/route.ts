import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Admin-only. Deletes customers, plus their orders, quotes and logins.
//   { ids, confirm: false }  -> deletes nothing, returns what would go.
//   { ids, confirm: true }   -> deletes.
// Mirrors the demo-data reset: orders first (items, proofs, invoices, etc.
// cascade), then the few tables that would otherwise block it, then the
// login itself (which removes the profile).
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role, is_demo_account").eq("id", user?.id).single();
  if (me?.role !== "admin" || me?.is_demo_account) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: any) => typeof x === "string") : [];
  if (ids.length === 0 || ids.length > 100) return NextResponse.json({ error: "Pick between 1 and 100 customers." }, { status: 400 });
  if (ids.includes(user!.id)) return NextResponse.json({ error: "You can't delete your own account." }, { status: 400 });

  const admin = createAdminClient();
  // Only real customer accounts, never an admin.
  const { data: customers } = await admin.from("profiles").select("id, full_name, role").in("id", ids).eq("role", "customer");
  const found = customers || [];
  if (found.length !== ids.length) return NextResponse.json({ error: "One or more of those aren't customers." }, { status: 400 });
  const cids = found.map((c: any) => c.id);

  const { data: orders } = await admin.from("orders").select("id, customer_id, amount_paid_cents").in("customer_id", cids);
  const { data: quotes } = await admin.from("quotes").select("id, customer_id").in("customer_id", cids);

  const summary = found.map((c: any) => {
    const os = (orders || []).filter((o: any) => o.customer_id === c.id);
    return {
      id: c.id,
      name: c.full_name,
      orders: os.length,
      quotes: (quotes || []).filter((q: any) => q.customer_id === c.id).length,
      paidCents: os.reduce((s: number, o: any) => s + (o.amount_paid_cents || 0), 0)
    };
  });

  if (!body.confirm) return NextResponse.json({ ok: true, summary });

  const orderIds = (orders || []).map((o: any) => o.id);
  const quoteIds = (quotes || []).map((q: any) => q.id);

  if (orderIds.length) {
    await admin.from("quote_requests").update({ converted_order_id: null }).in("converted_order_id", orderIds);
    await admin.from("quotes").update({ converted_order_id: null }).in("converted_order_id", orderIds);
    await admin.from("coupon_redemptions").delete().in("order_id", orderIds);
  }
  await admin.from("coupon_redemptions").delete().in("customer_id", cids);
  if (quoteIds.length) {
    const { error } = await admin.from("quotes").delete().in("id", quoteIds);
    if (error) return NextResponse.json({ error: `Deleting quotes: ${error.message}` }, { status: 500 });
  }
  if (orderIds.length) {
    const { error } = await admin.from("orders").delete().in("id", orderIds);
    if (error) return NextResponse.json({ error: `Deleting orders: ${error.message}` }, { status: 500 });
  }

  let deleted = 0;
  const failed: string[] = [];
  for (const c of found as any[]) {
    const { error } = await admin.auth.admin.deleteUser(c.id);
    if (error) {
      // Some customers are saved without a login; remove just the profile.
      const { error: pErr } = await admin.from("profiles").delete().eq("id", c.id);
      if (pErr) { failed.push(`${c.full_name}: ${pErr.message}`); continue; }
    }
    deleted++;
  }
  return NextResponse.json({ ok: failed.length === 0, deleted, failed });
}
