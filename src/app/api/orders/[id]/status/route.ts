import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendReviewRequestForOrder } from "@/lib/reviewRequest";
import { issueInvoiceForOrder, generateInvoicePdfForOrder } from "@/lib/invoice";
import { sendOrderStatusEmail } from "@/lib/email";
import { shouldNotify } from "@/lib/notify";
import { getOrCreatePickupSchedulingUrl } from "@/lib/pickupScheduling";
import { ProductType } from "@/lib/statusSteps";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();

  if (adminProfile?.role !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const { status } = await req.json();
  const admin = createAdminClient();

  // Marking an order ready for pickup/delivery sets its estimated date to the
  // day it actually became ready (Eastern time), the first time only.
  const { data: before } = await admin.from("orders").select("status").eq("id", params.id).maybeSingle();
  const readyToday = status === "ready_for_pickup" && before?.status !== "ready_for_pickup"
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
    : null;

  // If a pickup/delivery is already scheduled, the date stays on that
  // appointment; only the earliest-schedulable date moves up to today.
  let keepScheduledDate = false;
  if (readyToday) {
    const { data: appt } = await admin.from("pickup_appointments").select("id").eq("order_id", params.id).eq("status", "scheduled").limit(1);
    keepScheduledDate = !!(appt && appt.length > 0);
  }

  const { data: order, error } = await admin
    .from("orders")
    .update({ status, ...(readyToday ? { ...(keepScheduledDate ? {} : { due_date: readyToday }), schedule_floor_date: readyToday } : {}) })
    .eq("id", params.id)
    .select("*, profiles:customer_id(email, full_name, has_real_email, notify_invoices, notify_order_updates)")
    .single();

  if (error || !order) {
    return NextResponse.json({ error: error?.message || "Order not found" }, { status: 400 });
  }

  const customer = (order as any).profiles;

  // Being built / being assembled notify the customer automatically with
  // a plain status update, same as order_placed. Ready for pickup also
  // notifies automatically, but with the invoice PDF attached — reusing
  // the exact same invoice-generation code as the manual "Send invoice"
  // button and the picked_up flow, so this never creates a second
  // invoice or a new invoice number; it always reuses whatever invoice
  // number already exists for this order (or creates the first one).
  // Every other status change stays silent — use the "Send email"
  // button on the order page for those.
  if (status === "being_built" || status === "being_assembled") {
    if (shouldNotify(customer, "order_updates")) {
      try {
        await sendOrderStatusEmail({
          toEmail: customer.email,
          customerName: customer.full_name,
          productType: order.product_type as ProductType,
          orderTitle: order.title,
          orderId: order.id,
          newStatus: status,
          fulfillmentMethod: order.fulfillment_method
        });
      } catch (err) {
        console.error("Status-update email failed to send:", err);
      }
    }
  }

  if (status === "ready_for_pickup") {
    let invoicePdfBuffer: Buffer | undefined;
    let invoiceNumber: number | undefined;
    let invoiceYear: number | undefined;
    try {
      const result = await generateInvoicePdfForOrder(order, customer);
      if (result) {
        invoicePdfBuffer = result.pdfBuffer;
        invoiceNumber = result.invoiceNumber;
        invoiceYear = result.invoiceYear;
      }
    } catch (err) {
      console.error("Invoice generation for Ready for Pickup email failed:", err);
    }

    // If this order still needs a pickup time scheduled, fold the
    // scheduling link into the same email below instead of sending a
    // second, separate one — getOrCreatePickupSchedulingUrl() is the
    // single no-duplicate guard shared by every path that can reach
    // ready_for_pickup, so this is always safe to call here.
    let schedulingUrl: string | undefined;
    try {
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || `https://${req.headers.get("host")}`;
      const schedulingResult = await getOrCreatePickupSchedulingUrl(order.id, siteUrl);
      if (schedulingResult.ok) schedulingUrl = schedulingResult.url;
    } catch (err) {
      console.error("Pickup scheduling link generation failed:", err);
    }

    if (shouldNotify(customer, "order_updates")) {
      const balanceDueCents = (order.price_cents || 0) - (order.amount_paid_cents || 0);
      try {
        await sendOrderStatusEmail({
          toEmail: customer.email,
          customerName: customer.full_name,
          productType: order.product_type as ProductType,
          orderTitle: order.title,
          orderId: order.id,
          newStatus: status,
          balanceDueCents,
          invoicePdfBuffer,
          invoiceNumber,
          invoiceYear,
          schedulingUrl,
          fulfillmentMethod: order.fulfillment_method,
          schedulingKind: order.fulfillment_method === "delivery" ? "delivery" : "pickup"
        });
        // The invoice went out attached to this email — record it so the
        // order page shows "Emailed" instead of "Not yet emailed".
        if (invoicePdfBuffer && invoiceNumber != null) {
          await admin.from("invoices")
            .update({ sent_at: new Date().toISOString() })
            .eq("order_id", order.id)
            .eq("invoice_number", invoiceNumber);
        }
      } catch (err) {
        console.error("Status-update email failed to send:", err);
      }
    }
  }

  if (status === "deposit_received") {
    // One "Deposit Received" email (same look as Ready for Pickup): total,
    // paid so far and what's still owed, with the updated invoice attached.
    // If the customer has opted out of order-update emails, the invoice is
    // still generated and stored, just not emailed.
    let invoicePdfBuffer: Buffer | undefined;
    let invoiceNumber: number | undefined;
    let invoiceYear: number | undefined;
    try {
      const result = await generateInvoicePdfForOrder(order, customer);
      if (result) {
        invoicePdfBuffer = result.pdfBuffer;
        invoiceNumber = result.invoiceNumber;
        invoiceYear = result.invoiceYear;
      }
    } catch (err) {
      console.error("Invoice generation failed:", err);
    }
    if (shouldNotify(customer, "order_updates")) {
      try {
        await sendOrderStatusEmail({
          toEmail: customer.email,
          customerName: customer.full_name,
          productType: order.product_type as ProductType,
          orderTitle: order.title,
          orderId: order.id,
          newStatus: status,
          priceCents: order.price_cents || 0,
          amountPaidCents: order.amount_paid_cents || 0,
          invoicePdfBuffer,
          invoiceNumber,
          invoiceYear,
          fulfillmentMethod: order.fulfillment_method
        });
        if (invoicePdfBuffer && invoiceNumber != null) {
          await admin.from("invoices")
            .update({ sent_at: new Date().toISOString() })
            .eq("order_id", order.id)
            .eq("invoice_number", invoiceNumber);
        }
      } catch (err) {
        console.error("Deposit-received email failed to send:", err);
      }
    }
  }

  if (status === "picked_up") {
    if ((order.amount_paid_cents || 0) < (order.price_cents || 0)) {
      // Marking picked up settles the balance. Record the remainder as its
      // own payment (method left blank) so the payment list adds up.
      const remainder = (order.price_cents || 0) - (order.amount_paid_cents || 0);
      await admin.from("order_payments").insert({ order_id: order.id, amount_cents: remainder, method: null, reference: null });
      await admin.from("orders").update({ amount_paid_cents: order.price_cents }).eq("id", order.id);
      order.amount_paid_cents = order.price_cents;
    }
    try {
      await issueInvoiceForOrder(order, customer);
    } catch (err) {
      console.error("Invoice generation failed:", err);
    }
    await sendReviewRequestForOrder(order.id, process.env.NEXT_PUBLIC_SITE_URL || `https://${req.headers.get("host")}`);
  }

  return NextResponse.json({ ok: true });
}
