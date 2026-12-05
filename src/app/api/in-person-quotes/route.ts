import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function requireAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  return profile?.role === "admin";
}

function addMinutes(time: string, minutes: number): string | null {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  if (total >= 24 * 60) return null; // must end the same day
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// Books an in-person quote (like measuring for a planter): saves it, and
// blocks that time so customers can't schedule a pickup or delivery over it.
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const customerId = typeof body.customerId === "string" ? body.customerId : "";
  const date = typeof body.date === "string" ? body.date : "";
  const time = typeof body.time === "string" ? body.time.slice(0, 5) : "";
  const duration = Number.isInteger(body.durationMinutes) ? body.durationMinutes : 60;
  const address = typeof body.address === "string" ? body.address.trim().slice(0, 300) : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";

  if (!customerId) return NextResponse.json({ error: "Pick a customer." }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Pick a date." }, { status: 400 });
  if (!/^\d{2}:\d{2}$/.test(time)) return NextResponse.json({ error: "Pick a time." }, { status: 400 });
  if (duration < 15 || duration > 480) return NextResponse.json({ error: "Pick how long it will take." }, { status: 400 });
  const endTime = addMinutes(time, duration);
  if (!endTime) return NextResponse.json({ error: "It has to end by midnight. Pick an earlier time or shorter length." }, { status: 400 });

  const admin = createAdminClient();
  const { data: customer } = await admin.from("profiles").select("id, full_name").eq("id", customerId).maybeSingle();
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });

  // Don't double-book over a pickup/delivery that's already scheduled.
  const { data: clashes } = await admin.from("pickup_appointments")
    .select("id").in("status", ["scheduled", "arrived"]).eq("appointment_date", date)
    .lt("block_start_at", `${date} ${endTime}:00`).gt("block_end_at", `${date} ${time}:00`);
  if (clashes && clashes.length > 0 && !body.force) {
    return NextResponse.json({ error: "A pickup or delivery is already booked during that time.", conflict: true }, { status: 409 });
  }

  const { data: blocked, error: blockErr } = await admin.from("schedule_blocked_times")
    .insert({ blocked_date: date, start_time: time, end_time: endTime, reason: `In-person quote: ${customer.full_name}` })
    .select("id").single();
  if (blockErr) return NextResponse.json({ error: blockErr.message }, { status: 400 });

  const { data, error } = await admin.from("in_person_quotes")
    .insert({ customer_id: customerId, visit_date: date, visit_time: time, duration_minutes: duration, address: address || null, notes: notes || null, blocked_time_id: blocked.id })
    .select().single();
  if (error) {
    await admin.from("schedule_blocked_times").delete().eq("id", blocked.id);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true, visit: data });
}
