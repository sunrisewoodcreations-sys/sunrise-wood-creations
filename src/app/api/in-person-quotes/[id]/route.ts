import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Mark an in-person quote done or cancelled. Either way the blocked time is
// released so customers can book it again.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { status } = await req.json().catch(() => ({}));
  if (status !== "done" && status !== "cancelled") return NextResponse.json({ error: "Invalid status" }, { status: 400 });

  const admin = createAdminClient();
  const { data: visit } = await admin.from("in_person_quotes").select("id, blocked_time_id").eq("id", params.id).maybeSingle();
  if (!visit) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { error } = await admin.from("in_person_quotes").update({ status, blocked_time_id: null }).eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (visit.blocked_time_id) await admin.from("schedule_blocked_times").delete().eq("id", visit.blocked_time_id);
  return NextResponse.json({ ok: true });
}
