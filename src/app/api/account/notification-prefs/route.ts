import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// A logged-in customer updating their OWN preferences — not admin-gated,
// but scoped strictly to the caller's own id, never anyone else's.
export async function PATCH(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const { notifyOrderUpdates, notifyInvoices, notifyProofs, notifyMessages, marketingEmails, smsOptIn } = await req.json();

  const { data: current } = await supabase.from("profiles").select("marketing_opt_out, sms_opt_in, phone").eq("id", user.id).single();
  const now = new Date().toISOString();
  const marketingChanged = typeof marketingEmails === "boolean" && marketingEmails !== !current?.marketing_opt_out;
  const smsWanted = typeof smsOptIn === "boolean" ? (smsOptIn && !!current?.phone) : !!current?.sms_opt_in;
  const smsChanged = smsWanted !== !!current?.sms_opt_in;

  const { error } = await supabase
    .from("profiles")
    .update({
      notify_order_updates: !!notifyOrderUpdates,
      notify_invoices: !!notifyInvoices,
      notify_proofs: !!notifyProofs,
      notify_messages: !!notifyMessages,
      ...(marketingChanged ? { marketing_opt_out: !marketingEmails, marketing_opt_out_at: marketingEmails ? null : now } : {}),
      ...(smsChanged ? { sms_opt_in: smsWanted, sms_opt_in_at: smsWanted ? now : null, sms_opt_in_source: smsWanted ? "account settings checkbox" : null } : {})
    })
    .eq("id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
