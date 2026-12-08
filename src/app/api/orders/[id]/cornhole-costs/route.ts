import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Admin-only. Saves what the top, frame and bags cost for a cornhole set
// (a dollar amount for the whole line, not per unit). The total goes into
// material_cost_cents so reports subtract it from revenue. Leaving all
// three blank clears it (reports then fall back to the product's default cost).
function toCents(v: any): number | null | "bad" {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  if (!isFinite(n) || n < 0 || n > 100000) return "bad";
  return Math.round(n * 100);
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const top = toCents(body.top), frame = toCents(body.frame), bags = toCents(body.bags), design = toCents(body.design);
  if (top === "bad" || frame === "bad" || bags === "bad" || design === "bad") return NextResponse.json({ error: "Enter the costs as dollar amounts, like 85.50." }, { status: 400 });

  const total = [top, frame, bags, design].every(v => v === null) ? null : (top || 0) + (frame || 0) + (bags || 0) + (design || 0);
  const update = { top_cost_cents: top, frame_cost_cents: frame, bags_cost_cents: bags, design_cost_cents: design, material_cost_cents: total };

  const admin = createAdminClient();
  if (body.itemId) {
    const { data: item } = await admin.from("order_items").select("id, product_type").eq("id", body.itemId).eq("order_id", params.id).maybeSingle();
    if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });
    if (item.product_type !== "cornhole") return NextResponse.json({ error: "These costs only apply to cornhole items." }, { status: 400 });
    const { error } = await admin.from("order_items").update(update).eq("id", item.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    // One cost box per order: every other cornhole line (bags, design fee, extra
    // sets) carries no cost of its own, so nothing is counted twice.
    await admin.from("order_items").update({ top_cost_cents: null, frame_cost_cents: null, bags_cost_cents: null, design_cost_cents: null, material_cost_cents: null })
      .eq("order_id", params.id).eq("product_type", "cornhole").neq("id", item.id);
  } else {
    const { data: order } = await admin.from("orders").select("id, product_type").eq("id", params.id).maybeSingle();
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    if (order.product_type !== "cornhole") return NextResponse.json({ error: "These costs only apply to cornhole orders." }, { status: 400 });
    const { error } = await admin.from("orders").update(update).eq("id", order.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true, totalCents: total });
}
