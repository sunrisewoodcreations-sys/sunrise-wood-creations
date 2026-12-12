import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { takePicketsFifo, returnPicketsNewestFirst } from "@/lib/pickets";

// The year's picket total also comes out of the pallets: saving a bigger number takes the
// difference off the oldest pallets, saving a smaller one (or clearing it) gives it back.
export async function PUT(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { year, picketsUsed } = await req.json();
  const y = Number(year);
  const n = picketsUsed === null || picketsUsed === "" ? null : Math.round(Number(picketsUsed));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return NextResponse.json({ error: "Bad year" }, { status: 400 });
  if (n !== null && (!isFinite(n) || n < 0 || n > 1000000)) return NextResponse.json({ error: "Enter a number of pickets" }, { status: 400 });

  const admin = createAdminClient();
  const { data: row } = await admin.from("yearly_picket_usage").select("applied_to_pallets").eq("year", y).maybeSingle();
  const applied = (row as any)?.applied_to_pallets ?? 0;
  const target = n ?? 0;
  const delta = target - applied;

  if (delta > 0) {
    const taken = await takePicketsFifo(admin, delta);
    if (!taken.ok) return NextResponse.json({ error: taken.error }, { status: 400 });
  } else if (delta < 0) {
    await returnPicketsNewestFirst(admin, -delta);
  }

  if (n === null) {
    const { error } = await admin.from("yearly_picket_usage").delete().eq("year", y);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  const { error } = await admin.from("yearly_picket_usage").upsert({ year: y, pickets_used: n, applied_to_pallets: n, updated_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
