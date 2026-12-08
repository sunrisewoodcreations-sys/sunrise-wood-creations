import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validatePaymentInput, syncOrderPaid } from "@/lib/payments";
import { regenerateInvoiceIfExists } from "@/lib/invoice";

async function requireAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  return p?.role === "admin";
}

// Add a payment (amount + how it was paid) to an order.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const raw = await req.json().catch(() => ({}));
  const v = validatePaymentInput(raw);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  // Optional date the money was actually received (YYYY-MM-DD). Today's date
  // (or none) just uses the current time.
  const todayEastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const d = typeof raw.paidDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.paidDate) && !isNaN(Date.parse(raw.paidDate)) ? raw.paidDate : null;
  const paidAt = d && d !== todayEastern ? new Date(`${d}T16:00:00Z`).toISOString() : null;
  const admin = createAdminClient();
  const { data: inserted, error } = await admin.from("order_payments").insert({
    order_id: params.id,
    amount_cents: v.value.amountCents,
    method: v.value.method,
    reference: v.value.reference || null,
    ...(paidAt ? { paid_at: paidAt } : {})
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const total = await syncOrderPaid(admin, params.id);
  return NextResponse.json({ ok: true, amountPaidCents: total, paymentId: inserted?.id });
}

// Remove a payment that was entered by mistake.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const paymentId = req.nextUrl.searchParams.get("paymentId");
  if (!paymentId) return NextResponse.json({ error: "Missing payment" }, { status: 400 });
  const admin = createAdminClient();
  const { error } = await admin.from("order_payments").delete().eq("id", paymentId).eq("order_id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const total = await syncOrderPaid(admin, params.id);
  return NextResponse.json({ ok: true, amountPaidCents: total });
}

// Change the date a payment was received. Entered as the calendar day (YYYY-MM-DD).
// If it is the first payment on the order (the deposit), the "Deposit received"
// step in the order's timeline is moved to the same day so both agree.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { paymentId, paidDate } = body;
  const hasMethod = "method" in body;
  const hasDate = paidDate !== undefined;
  if (!paymentId || (!hasMethod && !hasDate)) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  if (hasDate && (typeof paidDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(paidDate) || isNaN(Date.parse(paidDate)))) {
    return NextResponse.json({ error: "Pick a valid date" }, { status: 400 });
  }

  const admin = createAdminClient();
  const update: Record<string, any> = {};

  // Change how it was paid (same rules as entering a payment).
  if (hasMethod) {
    const v = validatePaymentInput({ amountCents: 1, method: body.method, reference: body.reference });
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    update.method = v.value.method;
    update.reference = v.value.reference || null;
  }

  let isFirst = false;
  if (hasDate) {
    // Midday UTC-ish keeps the same calendar day in Eastern time year-round.
    const stamp = new Date(`${paidDate}T16:00:00Z`).toISOString();
    update.paid_at = stamp;
    const { data: all } = await admin.from("order_payments").select("id, paid_at").eq("order_id", params.id).order("paid_at", { ascending: true });
    isFirst = !!all && all.length > 0 && all[0].id === paymentId;
  }

  const { error } = await admin.from("order_payments").update(update).eq("id", paymentId).eq("order_id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  if (isFirst) {
    await admin.from("order_status_history").update({ created_at: update.paid_at }).eq("order_id", params.id).eq("status", "deposit_received");
  }
  if (hasMethod) await syncOrderPaid(admin, params.id);
  // Keep the saved invoice PDF in step with the edit (quietly: no email).
  try { await regenerateInvoiceIfExists(params.id); } catch (err) { console.error("Invoice refresh failed:", err); }
  return NextResponse.json({ ok: true, movedDepositStep: isFirst });
}
