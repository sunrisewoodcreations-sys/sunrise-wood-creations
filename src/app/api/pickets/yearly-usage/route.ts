import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function PUT(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { year, picketsUsed } = await req.json();
  const y = Number(year);
  const n = picketsUsed === null || picketsUsed === "" ? null : Math.round(Number(picketsUsed));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return NextResponse.json({ error: "Bad year" }, { status: 400 });
  if (n === null) {
    const { error } = await supabase.from("yearly_picket_usage").delete().eq("year", y);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (!isFinite(n) || n < 0 || n > 1000000) return NextResponse.json({ error: "Enter a number of pickets" }, { status: 400 });
  const { error } = await supabase.from("yearly_picket_usage").upsert({ year: y, pickets_used: n, updated_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
