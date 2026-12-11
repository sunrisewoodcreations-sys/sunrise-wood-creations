import RegenerateCutListButton from "@/components/RegenerateCutListButton";
import Link from "next/link";
import { proofViewedLabel } from "@/lib/proofViews";
import { invoiceDownloadUrl } from "@/lib/invoiceNames";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { formatInvoiceNumber } from "@/lib/invoice";
import ProgressTracker from "@/components/ProgressTracker";
import StatusUpdater from "@/components/StatusUpdater";
import CornholeCostsForm from "@/components/CornholeCostsForm";
import OutsourcedParts from "@/components/OutsourcedParts";
import SendProofForm from "@/components/SendProofForm";
import DeleteOrderButton from "@/components/DeleteOrderButton";
import PrivateNoteForm from "@/components/PrivateNoteForm";
import { applyStepDates } from "@/lib/stepDates";
import AddItemsToOrder from "@/components/AddItemsToOrder";
import { getBagSets } from "@/lib/bagSetsServer";
import AmountPaidForm from "@/components/AmountPaidForm";
import EditOrderDateForm from "@/components/EditOrderDateForm";
import EditDueDateForm from "@/components/EditDueDateForm";
import { formatCalendarDate } from "@/lib/dateDisplay";
import SendStatusEmailButton from "@/components/SendStatusEmailButton";
import SendInvoiceButton from "@/components/SendInvoiceButton";
import OrderChat from "@/components/OrderChat";
import AdminScheduleForm from "@/components/AdminScheduleForm";
import PickupProofPhotos from "@/components/PickupProofPhotos";
import { listProofPhotos } from "@/lib/pickupProof";
import OrderTimeline from "@/components/OrderTimeline";
import { getOrderTimeline } from "@/lib/orderTimeline";
import { productLabel, ProductType } from "@/lib/statusSteps";
import { getWorkflowStage } from "@/lib/workflow";
import { checkMaterialAvailabilityForOrder } from "@/lib/materialPlanning";
import WorkflowProgress from "@/components/WorkflowProgress";
import OrderBackLink from "@/components/OrderBackLink";

export default async function AdminOrderDetailPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: order } = await supabase
    .from("orders")
    .select("*, profiles:customer_id(id, full_name, email)")
    .eq("id", params.id)
    .single();

  if (!order) notFound();

  // The demo account can only ever open orders flagged as its own demo
  // data — list pages already filter this way, but a real order's UUID
  // is effectively unguessable regardless; this guard exists so the
  // detail page itself refuses too, rather than relying only on the
  // tester never typing a URL directly.
  const { data: currentProfile } = await supabase.from("profiles").select("is_demo_account").eq("id", user?.id).maybeSingle();
  if (currentProfile?.is_demo_account && !order.is_demo) notFound();

  const customer = (order as any).profiles;
  const { data: addOnProducts } = await supabase
    .from("products")
    .select("id, product_type, name, size_details, price_cents")
    .order("name");
  const addOnBagSets = await getBagSets();
  const timelineEvents = await getOrderTimeline(order.id);
  const { count: activeAppointmentCount } = await supabase
    .from("pickup_appointments").select("id", { count: "exact", head: true })
    .eq("order_id", order.id).in("status", ["scheduled", "arrived"]);
  // The customer's booked pickup/delivery time, shown right on the order
  // once the order is ready.
  const { data: apptRow } = await supabase
    .from("pickup_appointments")
    .select("appointment_date, appointment_time, appointment_type, status, rescheduled_by")
    .eq("order_id", order.id).in("status", ["scheduled", "arrived"])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const apptWhen = apptRow
    ? (() => {
        const [h, m] = String(apptRow.appointment_time).split(":").map(Number);
        const day = new Date(`${apptRow.appointment_date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
        const time = `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
        return `${day} at ${time}`;
      })()
    : null;
  const apptKind = (apptRow as any)?.appointment_type === "delivery" || order.fulfillment_method === "delivery" ? "Delivery" : "Pickup";
  const { data: privateNoteRow } = await supabase.from("order_private_notes").select("note").eq("order_id", order.id).maybeSingle();
  const proofPhotos = await listProofPhotos(order.id).catch(() => []);

  const { data: proofs } = await supabase
    .from("proofs")
    .select("*")
    .eq("order_id", order.id)
    .order("sent_at", { ascending: false });

  const isWaitingOnCustomer = (proofs || []).some((p: any) => p.status === "pending");

  // Only worth checking material availability if it would actually
  // change anything — an order that's already past the "would this be
  // ready to build" point doesn't need it.
  const needsMaterialCheck = order.production_date && order.production_status === "waiting" && !isWaitingOnCustomer && order.status !== "picked_up";
  const materialCheck = needsMaterialCheck ? await checkMaterialAvailabilityForOrder(order.id) : null;

  const workflowStage = getWorkflowStage(order, isWaitingOnCustomer, materialCheck ? materialCheck.available : null);

  const { data: history } = await supabase
    .from("order_status_history")
    .select("status, created_at")
    .eq("order_id", order.id)
    .order("created_at", { ascending: true });

  const { data: invoices } = await supabase
    .from("invoices")
    .select("*")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false });

  const { data: orderItems } = await supabase
    .from("order_items")
    .select("*")
    .eq("order_id", order.id)
    .order("created_at", { ascending: true });

  // Planter orders: pickets and cost come from the cut list (read-only).
  const planterLines = (orderItems || []).filter((it: any) => it.product_type === "planter");
  const planterUsage = planterLines.length > 0
    ? {
        pickets: planterLines.reduce((a: number, it: any) => a + (it.pickets_used || 0), 0),
        cents: planterLines.reduce((a: number, it: any) => a + (it.material_cost_cents || 0), 0),
        planned: planterLines.some((it: any) => it.material_cost_planned)
      }
    : order.product_type === "planter"
      ? { pickets: (order as any).pickets_used || 0, cents: (order as any).material_cost_cents || 0, planned: !!(order as any).material_cost_planned }
      : null;
  const hasPlanterUsage = planterUsage && (planterUsage.pickets > 0 || planterUsage.cents > 0);

  // The one cornhole line that carries the order's cost box (top, frame, bags, design fee).
  const cornholeLines = (orderItems || []).filter((it: any) => it.product_type === "cornhole");
  const mainCornholeId = (cornholeLines.find((it: any) => !/^\s*(design fee|cornhole bags)/i.test(it.title || "")) || cornholeLines[0])?.id;

  // Cornhole orders: cost to make comes from the parts-cost box (top, frame, bags, design fee).
  const cornholeCostSrc: any = cornholeLines.length > 0
    ? (cornholeLines.find((it: any) => it.id === mainCornholeId) || cornholeLines[0])
    : (order.product_type === "cornhole" ? order : null);
  const cornholeCostCents = cornholeCostSrc
    ? (cornholeCostSrc.top_cost_cents || 0) + (cornholeCostSrc.frame_cost_cents || 0) + (cornholeCostSrc.bags_cost_cents || 0) + (cornholeCostSrc.design_cost_cents || 0)
    : null;


  // Keep the earliest time each status was reached, in case a status
  // ever gets logged more than once.
  const { data: paymentRows } = await supabase
    .from("order_payments")
    .select("id, amount_cents, method, reference, paid_at")
    .eq("order_id", params.id)
    .order("paid_at", { ascending: true });
  const payments = (paymentRows || []) as any[];
  const statusTimestamps: Record<string, string> = {};
  (history || []).forEach((h: any) => {
    if (!statusTimestamps[h.status]) {
      statusTimestamps[h.status] = h.created_at;
    }
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <OrderBackLink customerId={customer.id} customerName={customer.full_name} />
        <DeleteOrderButton orderId={order.id} orderTitle={order.title} />
      </div>

      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-7 mb-6">
        <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">
          {productLabel(order.product_type as ProductType)} — {order.title}
        </h1>
        <p className="text-sm text-[#1E3A5F]/60 mb-1">Customer: {customer.full_name} ({customer.email})</p>
        <EditOrderDateForm orderId={order.id} initialDate={order.created_at} />
        <EditDueDateForm orderId={order.id} initialDueDate={order.due_date} fulfillmentMethod={order.fulfillment_method} />
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs text-[#1E3A5F]/50">Production date:</span>
          <span className="text-sm font-semibold text-[#1E3A5F]">
            {order.production_date ? formatCalendarDate(order.production_date) : "—"}
          </span>
          <span className="text-xs text-[#1E3A5F]/40 italic">
            {["ready_for_pickup", "completed"].includes(order.production_status)
              ? "(locked — already ready/complete)"
              : "(auto-set to 1 day before pickup)"}
          </span>
        </div>
        <p className="text-sm text-[#1E3A5F]/60 mb-4">
          {order.size_details} · ${(order.price_cents / 100).toFixed(2)} · Placed {new Date(order.created_at).toLocaleDateString()}
        </p>

        {orderItems && orderItems.length > 0 ? (
          orderItems.map((it: any) => (
            // One cost box per order: only the main cornhole line gets it. Add-on lines
            // (bags, design fee) never get a box of their own.
            it.product_type === "cornhole" && it.id !== mainCornholeId ? null :
            it.product_type === "cornhole" ? (
              <CornholeCostsForm
                key={it.id}
                orderId={order.id}
                itemId={it.id}
                itemTitle={it.title}
                initialTop={it.top_cost_cents ?? null}
                initialFrame={it.frame_cost_cents ?? null}
                initialBags={it.bags_cost_cents ?? null}
                initialDesign={it.design_cost_cents ?? null}
              />
            ) :
            null
          ))
        ) : order.product_type === "cornhole" ? (
          <CornholeCostsForm
            orderId={order.id}
            itemTitle={order.title}
            initialTop={(order as any).top_cost_cents ?? null}
            initialFrame={(order as any).frame_cost_cents ?? null}
            initialBags={(order as any).bags_cost_cents ?? null}
            initialDesign={(order as any).design_cost_cents ?? null}
          />
        ) : (
          null
        )}

        {cornholeCostCents != null && (
          <div className="mb-4 border border-[#1E3A5F]/10 rounded-lg bg-white px-4 py-3 text-sm text-[#1E3A5F]">
            <span className="text-[#1E3A5F]/60">Cost to make:</span> <span className="font-semibold">${(cornholeCostCents / 100).toFixed(2)}</span>
            <p className="text-xs text-[#1E3A5F]/50 mt-1">{cornholeCostCents > 0 ? "Adds up the top, frame, bags and design fee from the parts cost box above." : "Fill in the parts cost box above and save, and the cost shows here."}</p>
          </div>
        )}

        {(planterUsage || (orderItems || []).some((it: any) => /planter/i.test(it.title || ""))) && <RegenerateCutListButton orderId={order.id} />}

        {planterUsage && (
          <div className="mb-4 border border-[#1E3A5F]/10 rounded-lg bg-white px-4 py-3 text-sm text-[#1E3A5F]">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span><span className="text-[#1E3A5F]/60">Pickets used:</span> <span className="font-semibold">{planterUsage.pickets}</span></span>
              <span><span className="text-[#1E3A5F]/60">Cost to make:</span> <span className="font-semibold">${(planterUsage.cents / 100).toFixed(2)}</span></span>
            </div>
            <p className="text-xs text-[#1E3A5F]/50 mt-1">
              {hasPlanterUsage
                ? <>Comes from the cut list{planterUsage.planned ? " (estimate until the pieces are added to stock)" : ""}. Not editable.</>
                : <>Not figured yet. Generate the cut list for this order and tap Add to Home Screen, and the pickets and cost fill in here.</>}
            </p>
          </div>
        )}

        {(() => {
          // What the order consists of: every line, always (even single-item orders).
          const rows: { id: string; title: string; details: string | null; qty: number; cents: number }[] =
            orderItems && orderItems.length > 0
              ? orderItems.map((it: any) => ({ id: it.id, title: it.title, details: it.size_details || null, qty: it.quantity || 1, cents: (it.unit_price_cents || 0) * (it.quantity || 1) }))
              : [{ id: "order", title: order.title, details: order.size_details || null, qty: (order as any).quantity || 1, cents: order.price_cents || 0 }];
          const itemsTotal = rows.reduce((a, r) => a + r.cents, 0);
          const other = (order.price_cents || 0) - itemsTotal;
          return (
            <div className="mb-4 border border-[#1E3A5F]/10 rounded-lg overflow-x-auto overflow-y-hidden">
              <div className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide px-3 py-2">What's in this order</div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[#1E3A5F]/60 text-xs">
                    <th className="text-left px-3 py-2 font-medium">Item</th>
                    <th className="text-right px-3 py-2 font-medium">Qty</th>
                    <th className="text-right px-3 py-2 font-medium">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} className="border-t border-[#1E3A5F]/10 align-top">
                      <td className="px-3 py-2 text-[#1E3A5F]">
                        {r.title}
                        {r.details && <div className="text-xs text-[#1E3A5F]/60">{r.details}</div>}
                      </td>
                      <td className="px-3 py-2 text-right text-[#1E3A5F]/70">{r.qty}</td>
                      <td className="px-3 py-2 text-right text-[#1E3A5F]/70">${(r.cents / 100).toFixed(2)}</td>
                    </tr>
                  ))}
                  {Math.abs(other) >= 1 && (
                    <tr className="border-t border-[#1E3A5F]/10">
                      <td className="px-3 py-2 text-[#1E3A5F]/60" colSpan={2}>{other > 0 ? "Tax, delivery & other" : "Discounts & other"}</td>
                      <td className="px-3 py-2 text-right text-[#1E3A5F]/70">{other < 0 ? "-" : ""}${(Math.abs(other) / 100).toFixed(2)}</td>
                    </tr>
                  )}
                  <tr className="border-t border-[#1E3A5F]/20 font-semibold text-[#1E3A5F]">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 text-right">${((order.price_cents || 0) / 100).toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}

        <AmountPaidForm
          orderId={order.id}
          priceCents={order.price_cents}
          initialAmountPaidCents={order.amount_paid_cents || 0}
          payments={payments}
        />

        <PrivateNoteForm orderId={order.id} initialNote={privateNoteRow?.note || ""} />

        {!["picked_up", "completed"].includes(order.status) && (
          <AddItemsToOrder orderId={order.id} currentTotalCents={order.price_cents || 0} products={(addOnProducts as any) || []} bagSets={addOnBagSets} />
        )}

        <div className="flex gap-2 mb-4 mt-4">
          <SendStatusEmailButton orderId={order.id} />
          <SendInvoiceButton orderId={order.id} />
        </div>

        {apptWhen ? (
          <div className="mb-4 bg-sage/10 border border-sage/30 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
            <strong>{apptKind} scheduled:</strong> {apptWhen}
            {apptRow?.status === "arrived" && <span className="ml-2 text-xs font-semibold text-sage">Customer has arrived</span>}
            {(apptRow as any)?.rescheduled_by === "customer" && <span className="ml-2 text-xs text-[#1E3A5F]/60">(customer rescheduled)</span>}
          </div>
        ) : order.status === "ready_for_pickup" ? (
          <div className="mb-4 bg-amber/10 border border-amber/30 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
            <strong>Ready for {apptKind.toLowerCase()}</strong> — no time scheduled yet.
          </div>
        ) : null}

        <StatusUpdater orderId={order.id} productType={order.product_type as ProductType} currentStatus={order.status} fulfillmentMethod={order.fulfillment_method} balanceCents={Math.max(0, (order.price_cents || 0) - (order.amount_paid_cents || 0))} />
        <ProgressTracker fulfillmentMethod={order.fulfillment_method} productType={order.product_type as ProductType} currentStatus={order.status} statusTimestamps={applyStepDates(statusTimestamps, order, payments[0]?.paid_at)} />

        <div className="mt-4 pt-4 border-t border-[#1E3A5F]/10">
          <div className="text-xs font-semibold text-[#1E3A5F]/50 uppercase tracking-wide mb-2">Production Workflow</div>
          <WorkflowProgress stage={workflowStage} fulfillmentMethod={order.fulfillment_method} />
          {(workflowStage === "scheduled" || workflowStage === "ready_to_build") && (
            <div className="mt-3 bg-amber/10 border border-amber/30 rounded-md px-3 py-2 text-xs text-[#1E3A5F]">
              <strong>This order won't show in the Manufacturing Queue yet.</strong> Either generate a cut list that
              covers its production date, or click "Start Production" on the Production Schedule — both move it into
              production the same way.
            </div>
          )}
        </div>

        {(((order as any).fulfillment_method === "pickup") || ((order as any).fulfillment_method === "delivery")) && order.status !== "picked_up" && (activeAppointmentCount || 0) === 0 && (
          <AdminScheduleForm
            orderId={order.id}
            isDelivery={(order as any).fulfillment_method === "delivery"}
            needsAddress={!((order as any).delivery_drive_minutes > 0)}
            initialAddress={(order as any).delivery_address || ""}
          />
        )}
      </div>

      {order.product_type === "cornhole" && (
        <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-7">
          <OutsourcedParts
            orderId={order.id}
            tops={(order as any).tops_status || "not_ordered"}
            frames={(order as any).frames_status || "not_ordered"}
            topsAt={(order as any).tops_status_at}
            framesAt={(order as any).frames_status_at}
          />
          <SendProofForm orderId={order.id} />

          {proofs && proofs.length > 0 && (
            <div className="mt-6">
              <h3 className="font-semibold text-[#1E3A5F] text-sm mb-3">Proof history</h3>
              {proofs.map((p: any) => (
                <div key={p.id} className="border-t border-[#1E3A5F]/10 pt-3 mt-3 first:border-0 first:pt-0 first:mt-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-mono text-[#1E3A5F]/50">
                      Sent {new Date(p.sent_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })} at{" "}
                      {new Date(p.sent_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET
                    </span>
                    <span className={`text-xs font-semibold px-2 py-1 rounded-full ${
                      p.status === "approved" ? "bg-sage/20 text-sage" :
                      p.status === "changes_requested" ? "bg-ember/20 text-ember" : "bg-amber/20 text-[#1E3A5F]"
                    }`}>
                      {p.status === "pending" ? "Awaiting response" : p.status === "approved" ? "Approved" : "Changes requested"}
                    </span>
                  </div>
                  <div className={`text-xs font-semibold mb-1 ${p.first_viewed_at ? "text-sage" : "text-ember"}`}>
                    {p.first_viewed_at ? "👁 " : "○ "}{proofViewedLabel(p)}
                  </div>
                  {p.responded_at && (
                    <div className="text-xs font-mono text-[#1E3A5F]/50 mb-1">
                      {p.status === "approved" ? "Approved" : "Responded"}{" "}
                      {new Date(p.responded_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })} at{" "}
                      {new Date(p.responded_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET
                    </div>
                  )}
                  {p.message && (
                    <p className="text-xs text-[#1E3A5F]/60 mb-1 whitespace-pre-line">Your note: {p.message}</p>
                  )}
                  {p.feedback && (
                    <p className="text-sm bg-cream p-3 rounded-md text-[#1E3A5F]/80">"{p.feedback}"</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {invoices && invoices.length > 0 && (
        <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-7 mt-6">
          <h3 className="font-semibold text-[#1E3A5F] text-sm mb-3">Invoices sent to customer</h3>
          {invoices.map((inv: any) => (
            <div key={inv.id} className="flex items-center justify-between border-t border-[#1E3A5F]/10 pt-3 mt-3 first:border-0 first:pt-0 first:mt-0">
              <div>
                <div className="text-sm font-semibold text-[#1E3A5F]">Invoice #{formatInvoiceNumber(inv.invoice_year, inv.invoice_number)}</div>
                <div className="text-xs font-mono text-[#1E3A5F]/50">
                  {inv.sent_at
                    ? `Emailed ${new Date(inv.sent_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })} at ${new Date(inv.sent_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET`
                    : "Not yet emailed"}
                </div>
              </div>
              {inv.pdf_url ? (
                <a
                  href={invoiceDownloadUrl(inv.pdf_url, inv.invoice_year, inv.invoice_number, customer.full_name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-ember hover:underline"
                >
                  Download PDF
                </a>
              ) : (
                <span className="text-xs text-[#1E3A5F]/40">Unavailable</span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-6">
        <PickupProofPhotos orderId={order.id} photos={proofPhotos} isDelivery={(order as any).fulfillment_method === "delivery"} />
      </div>

      <div className="mt-6">
        <OrderChat orderId={order.id} currentUserId={user!.id} isAdmin />
      </div>

      <div className="mt-6">
        <OrderTimeline events={timelineEvents} />
      </div>
    </div>
  );
}
