import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendInPersonQuoteReminder } from "@/lib/email";
import { easternToUtcMs } from "@/lib/scheduleCore";

// Emails the shop about 30 minutes before each in-person quote, with the
// customer's address. Each is sent once (reminder_sent_at). Called every
// 10 minutes by the database timer; safe to call as often as you like.
// Auth: the CRON_SECRET (same as the other cron routes) or the private
// token the database timer holds.
async function authorized(req: NextRequest) {
  const header = req.headers.get("authorization") || "";
  if (process.env.CRON_SECRET && header === `Bearer ${process.env.CRON_SECRET}`) return true;
  const { data } = await createAdminClient().from("internal_cron_token").select("token").eq("id", 1).maybeSingle();
  return !!data?.token && header === `Bearer ${data.token}`;
}

export async function GET(req: NextRequest) {
  if (!(await authorized(req))) return NextResponse.json({ error: "Not authorized" }, { status: 401 });

  const admin = createAdminClient();
  const nowMs = Date.now();
  const { data: visits } = await admin.from("in_person_quotes")
    .select("id, visit_date, visit_time, address, notes, duration_minutes, profiles:customer_id(full_name, phone, address, is_demo_account)")
    .eq("status", "scheduled")
    .is("reminder_sent_at", null)
    .gte("visit_date", new Date(nowMs - 86400000).toISOString().slice(0, 10))
    .lte("visit_date", new Date(nowMs + 2 * 86400000).toISOString().slice(0, 10));

  let sent = 0;
  for (const v of visits || []) {
    const msUntil = easternToUtcMs(v.visit_date, String(v.visit_time).slice(0, 5)) - nowMs;
    // Due once it's within ~35 minutes (slack so a 10-minute timer can't miss it).
    if (msUntil <= 0 || msUntil > 35 * 60000) continue;
    const customer = (v as any).profiles;
    try {
      await sendInPersonQuoteReminder({
        customerName: customer?.full_name || "Customer",
        phone: customer?.phone || null,
        address: v.address || customer?.address || null,
        timeDisplay: new Date(`${v.visit_date}T${String(v.visit_time).slice(0, 5)}:00Z`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }),
        durationMinutes: v.duration_minutes,
        notes: v.notes,
        forceDemo: !!customer?.is_demo_account
      });
      await admin.from("in_person_quotes").update({ reminder_sent_at: new Date().toISOString() }).eq("id", v.id);
      sent++;
    } catch (err) {
      console.error("In-person quote reminder failed:", err);
    }
  }
  return NextResponse.json({ ok: true, sent });
}
