import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { isDemoAccountRequest } from "@/lib/demoMode";
import { productLabel, statusLabel, statusColor, ProductType } from "@/lib/statusSteps";
import SendInvoiceButton from "@/components/SendInvoiceButton";
import SendStatusEmailButton from "@/components/SendStatusEmailButton";
import { formatCalendarDate } from "@/lib/dateDisplay";
import { getMaterialRequirements } from "@/lib/materialPlanning";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildPicketPlan, cedarBoardsNeeded } from "@/lib/picketPlan";
import { estimatePicketCosts } from "@/lib/pickets";
import PendingInventoryBatches, { PendingBatch } from "@/components/PendingInventoryBatches";

// Same Eastern-time helpers already duplicated across the other report
// pages in this app — kept local here too, rather than touching any
// shared/other files.
function easternMidnightUtc(year: number, month: number, day: number): Date {
  for (const offsetHours of [4, 5]) {
    const guess = new Date(Date.UTC(year, month - 1, day, offsetHours, 0, 0));
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false
    }).formatToParts(guess);
    const y = Number(parts.find(p => p.type === "year")?.value);
    const m = Number(parts.find(p => p.type === "month")?.value);
    const d = Number(parts.find(p => p.type === "day")?.value);
    const h = Number(parts.find(p => p.type === "hour")?.value) % 24;
    if (y === year && m === month && d === day && h === 0) return guess;
  }
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

function easternDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric"
  }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === "year")?.value),
    month: Number(parts.find(p => p.type === "month")?.value),
    day: Number(parts.find(p => p.type === "day")?.value)
  };
}
function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

// Small hand-written inline icons — no icon library added. Each uses
// currentColor so it inherits whatever text color is passed to it.
function Icon({ name, className }: { name: string; className?: string }) {
  const common = { className, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, viewBox: "0 0 24 24" };
  switch (name) {
    case "box":
      return <svg {...common}><path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" /></svg>;
    case "hammer":
      return <svg {...common}><path d="M14.5 3.5l6 6L18 12l-6-6 2.5-2.5z" /><path d="M13 8L4 17l3 3 9-9" /></svg>;
    case "check-circle":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 5-5" /></svg>;
    case "message":
      return <svg {...common}><path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 8.3 8.3 0 0 1-3.8-.9L3 21l1.9-5.7a8.3 8.3 0 0 1-.9-3.8A8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z" /></svg>;
    case "dollar":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v10M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.3c0 1.4 1.3 1.9 3 2.2 1.7.3 3 .9 3 2.3 0 1.3-1.3 2.2-3 2.2s-3-1-3-2.4" /></svg>;
    case "clock-alert":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case "trending-up":
      return <svg {...common}><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>;
    case "layers":
      return <svg {...common}><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></svg>;
    default:
      return null;
  }
}

function SummaryCard({
  label, value, subValue, color, href, icon, tint, compact
}: { label: string; value: string | number; subValue?: string; color?: string; href?: string; icon: string; tint: string; compact?: boolean }) {
  const content = (
    <div className={`bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm transition-all ${compact ? "p-3 sm:p-5" : "p-5"} ${href ? "hover:shadow-lg hover:border-[#1E3A5F]/30 hover:-translate-y-0.5 cursor-pointer" : ""}`}>
      <div className={`flex items-center justify-between ${compact ? "mb-1.5 sm:mb-3" : "mb-3"}`}>
        <div className="text-xs text-[#1E3A5F]/50 uppercase tracking-wide font-semibold">{label}</div>
        <div className={`rounded-lg flex items-center justify-center flex-shrink-0 ${compact ? "w-6 h-6 sm:w-8 sm:h-8" : "w-8 h-8"} ${tint}`}>
          <Icon name={icon} className="w-4 h-4" />
        </div>
      </div>
      <div className={`font-display font-semibold ${compact ? "text-lg sm:text-3xl" : "text-3xl"} ${color || "text-[#1E3A5F]"}`}>{value}</div>
      {subValue && <div className="text-xs text-[#1E3A5F]/50 mt-1">{subValue}</div>}
    </div>
  );
  if (!href) return content;
  return <Link href={href} className="block">{content}</Link>;
}

function SectionCard({ title, children, emptyText, emptyIcon, count }: { title: string; children: React.ReactNode; emptyText?: string; emptyIcon?: string; count?: number }) {
  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
      <div className="px-4 py-3.5 border-b border-[#1E3A5F]/10 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#1E3A5F]">{title}</h2>
        {typeof count === "number" && count > 0 && (
          <span className="text-xs font-semibold text-[#1E3A5F]/40 bg-[#1E3A5F]/5 px-2 py-0.5 rounded-full">{count}</span>
        )}
      </div>
      <div>
        {children || (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8">
            <Icon name={emptyIcon || "layers"} className="w-6 h-6 text-[#1E3A5F]/25" />
            <p className="text-sm text-[#1E3A5F]/50">{emptyText}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// The status-mix legend below combines orders across every product type
// at once, so it needs a label per raw status key that isn't tied to one
// product type's step list (statusLabel() requires a specific type).
const STATUS_MIX_LABELS: Record<string, string> = {
  order_placed: "Order placed",
  deposit_received: "Deposit received",
  design_proof_sent: "Design proof sent",
  design_approved: "Design approved",
  being_assembled: "Being made",
  being_built: "Being built",
  ready_for_pickup: "Ready for pickup",
  picked_up: "Picked up"
};

function TaskSection({
  emoji, title, orders, showBalance
}: { emoji: string; title: string; orders: any[]; showBalance?: boolean }) {
  if (orders.length === 0) return null;
  return (
    <div className="mb-6">
      <h2 className="font-display text-base text-[#1E3A5F] mb-2">{emoji} {title} ({orders.length})</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
        {orders.map((o: any) => {
          const balanceCents = (o.price_cents || 0) - (o.amount_paid_cents || 0);
          return (
            <div
              key={o.id}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/60 transition-colors"
            >
              <div className="min-w-0">
                <Link href={`/admin/orders/${o.id}`} className="text-sm font-semibold text-[#1E3A5F] truncate hover:underline block">
                  {productLabel(o.product_type as ProductType)} — {o.title}
                </Link>
                <div className="text-xs text-[#1E3A5F]/60">
                  <Link href={`/admin/customers/${o.customer_id}`} className="hover:underline hover:text-[#1E3A5F]">
                    {o.profiles?.full_name}
                  </Link>
                  {o.due_date && ` · Due ${formatCalendarDate(o.due_date)}`}
                </div>
              </div>
              {showBalance && (
                <span className="text-sm font-bold text-ember flex-shrink-0">${(balanceCents / 100).toFixed(2)} due</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuoteRequestTaskSection({ requests }: { requests: any[] }) {
  if (requests.length === 0) return null;
  return (
    <div className="mb-6">
      <h2 className="font-display text-base text-[#1E3A5F] mb-2">📨 New Quote Requests ({requests.length})</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
        {requests.map((q: any) => (
          <Link
            key={q.id}
            href="/admin/quotes?tab=requests"
            className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/60 transition-colors"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#1E3A5F] truncate">{q.name}</div>
              <div className="text-xs text-[#1E3A5F]/60">{q.product_type || "General inquiry"}</div>
            </div>
            <span className="text-xs text-[#1E3A5F]/40 flex-shrink-0">
              {new Date(q.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function PendingReviewsTaskSection({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <div className="mb-6">
      <h2 className="font-display text-base text-[#1E3A5F] mb-2">⭐ Pending Reviews ({count})</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
        <Link href="/admin/reviews" className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-cream/60 transition-colors">
          <span className="text-sm text-[#1E3A5F]">Customer reviews waiting for approval</span>
          <span className="text-xs text-ember font-semibold">Review →</span>
        </Link>
      </div>
    </div>
  );
}

function PendingFaqTaskSection({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <div className="mb-6">
      <h2 className="font-display text-base text-[#1E3A5F] mb-2">❓ New Questions ({count})</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
        <Link href="/admin/faq" className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-cream/60 transition-colors">
          <span className="text-sm text-[#1E3A5F]">Customer questions waiting for an answer</span>
          <span className="text-xs text-ember font-semibold">Answer →</span>
        </Link>
      </div>
    </div>
  );
}

function LowInventoryTaskSection({ products }: { products: any[] }) {
  if (products.length === 0) return null;
  return (
    <div className="mb-6">
      <h2 className="font-display text-base text-[#1E3A5F] mb-2">📦 Low Inventory ({products.length})</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
        {products.map((p: any) => (
          <Link
            key={p.id}
            href="/admin/products"
            className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/60 transition-colors"
          >
            <span className="text-sm font-semibold text-[#1E3A5F] truncate">{p.name}</span>
            <span className="text-sm font-bold text-ember flex-shrink-0">{p.stock_quantity ?? 0} left</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Precaution, not a fix for a known bug here — this page already uses
// createClient() (which reads cookies()), so Next.js should already
// treat it as dynamic automatically. Making it explicit removes any
// doubt, especially given a similar-looking admin page recently turned
// out to have a real staleness issue (root cause was different, but
// this costs nothing and rules the same class of problem out here).
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = createClient();
  const isDemoAccount = await isDemoAccountRequest();
  const { year, month, day } = easternDateParts(new Date());
  const todayStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const [
    { data: orders },
    { data: pendingProofs },
    { data: pickupEventsThisMonth },
    { data: picketPurchases },
    { data: recentMessages },
    { data: recentQuotes },
    { data: unrespondedQuoteRequests },
    { data: products },
    { data: quotes },
    materialsNeeded,
    { data: pickupAppointmentsThisWeek }
  ] = await Promise.all([
    supabase.from("orders").select("*, profiles:customer_id(full_name)").eq("is_demo", isDemoAccount).order("created_at", { ascending: false }),
    supabase.from("proofs").select("order_id").eq("status", "pending"),
    supabase.from("order_status_history").select("order_id, created_at").eq("status", "picked_up")
      .gte("created_at", easternMidnightUtc(year, month, 1).toISOString())
      .lt("created_at", easternMidnightUtc(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1).toISOString()),
    supabase.from("picket_purchases").select("remaining_quantity"),
    supabase.from("order_messages").select("id, order_id, sender_role, body, created_at, orders:order_id(id, title, product_type, customer_id, profiles:customer_id(full_name))").order("created_at", { ascending: false }),
    supabase.from("quote_requests").select("*").order("created_at", { ascending: false }).limit(5),
    supabase.from("quote_requests").select("id, name, email, product_type, created_at").eq("responded", false).order("created_at", { ascending: false }),
    supabase.from("products").select("*"),
    supabase.from("quotes").select("id, status, expiration_date, total_cents"),
    // Wide window (not just today) so this reflects "all active orders",
    // reusing Material Planning's own function rather than a second
    // shortage calculation — if it ever needs a smarter definition of
    // "active," that only has to change in one place.
    getMaterialRequirements(todayStr, addDaysToDateStr(todayStr, 60), "Active orders"),
    // Safe even before the pickup scheduling migration has been run —
    // Supabase returns a null-data error rather than throwing, so this
    // never crashes the Dashboard if that table doesn't exist yet.
    supabase.from("pickup_appointments")
      .select("id, appointment_date, appointment_time, status, orders:order_id(id, title, profiles:customer_id(full_name))")
      .eq("status", "scheduled")
      .gte("appointment_date", todayStr)
      .lte("appointment_date", addDaysToDateStr(todayStr, 7))
      .order("appointment_date", { ascending: true })
  ]);

  // Separate, independent fetch — reviews and FAQ questions aren't
  // demo-scoped data (no is_demo column on either table, since these
  // are site-wide content, not per-customer records), so this
  // deliberately isn't threaded into the demo-filtered Promise.all above.
  // Saved picket plans waiting to be added to finished-goods inventory.
  // Safe if the table is missing (returns null data rather than throwing).
  const { data: savedLists } = await supabase
    .from("saved_cut_lists")
    .select("id, name, created_at, result_json")
    .order("created_at", { ascending: false })
    .limit(50);
  const pendingBatches: PendingBatch[] = (savedLists || [])
    .filter((l: any) => l.result_json?.inventory?.status === "pending" && Array.isArray(l.result_json.inventory.items))
    .map((l: any) => ({ id: l.id, name: l.name, createdAt: l.created_at, items: l.result_json.inventory.items, _json: l.result_json }));

  // What each waiting batch costs to make, from its cut list's real picket count.
  // Read-only: shown on the Home Screen, never typed in.
  try {
    const adminDb = createAdminClient();
    const prodIds = Array.from(new Set(pendingBatches.flatMap(b => b.items.map(i => i.productId))));
    const { data: prodRows } = prodIds.length ? await adminDb.from("products").select("id, pickets_per_unit").in("id", prodIds) : { data: [] as any[] };
    const perUnit: Record<string, number> = {};
    (prodRows || []).forEach((p: any) => { perUnit[p.id] = p.pickets_per_unit || 0; });
    for (const b of pendingBatches as any[]) {
      const plan = buildPicketPlan(b.items.map((i: any) => ({ productId: i.productId, quantity: i.quantity })), perUnit, cedarBoardsNeeded(b._json));
      if (!plan) continue;
      const totals = plan.map((l: number[]) => l.reduce((a, n) => a + n, 0));
      const costs = await estimatePicketCosts(adminDb, totals);
      if (!costs) continue;
      b.items.forEach((i: any, n: number) => { i.pickets = totals[n]; i.costCents = costs[n]; });
    }
  } catch (e) { console.error("Batch cost failed:", e); }

  const [{ count: pendingReviewsCount }, { count: pendingFaqCount }] = await Promise.all([
    supabase.from("product_reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("faq_questions").select("id", { count: "exact", head: true }).eq("status", "pending")
  ]);

  const allOrders = orders || [];

  // --- This year: order count and how long invoice -> picked up/delivered takes ---
  // The invoice date is the order's created date (what the invoice shows).
  // Picked up / delivered is the "picked_up" status change.
  const yearStartIso = easternMidnightUtc(year, 1, 1).toISOString();
  const { data: pickedUpYearEvents } = await supabase
    .from("order_status_history").select("order_id, created_at").eq("status", "picked_up").gte("created_at", yearStartIso);
  const ordersThisYear = allOrders.filter(o => o.created_at >= yearStartIso);
  const pickedUpAtByOrder = new Map<string, string>();
  for (const e of (pickedUpYearEvents || []) as any[]) {
    if (!pickedUpAtByOrder.has(e.order_id) || e.created_at < pickedUpAtByOrder.get(e.order_id)!) pickedUpAtByOrder.set(e.order_id, e.created_at);
  }
  const daysToFinish = ordersThisYear
    .filter(o => pickedUpAtByOrder.has(o.id))
    .map(o => Math.max(0, (new Date(pickedUpAtByOrder.get(o.id)!).getTime() - new Date(o.created_at).getTime()) / 86400000));
  const completedThisYear = daysToFinish.length;
  const avgDaysToFinish = completedThisYear ? daysToFinish.reduce((a, c) => a + c, 0) / completedThisYear : null;

  // --- Summary card calculations ---
  const newOrders = allOrders.filter(o => o.status === "order_placed").length;
  const readyForPickup = allOrders.filter(o => o.status === "ready_for_pickup").length;
  const inProduction = allOrders.filter(o => !["order_placed", "ready_for_pickup", "picked_up"].includes(o.status)).length;
  const waitingOnCustomerOrderIds = new Set((pendingProofs || []).map((p: any) => p.order_id));
  const waitingOnCustomer = waitingOnCustomerOrderIds.size;
  const waitingOnPaymentOrders = allOrders.filter(o => o.status !== "picked_up" && (o.amount_paid_cents || 0) < (o.price_cents || 0));
  const waitingOnPayment = waitingOnPaymentOrders.length;
  const outstandingBalanceCents = waitingOnPaymentOrders.reduce(
    (sum, o) => sum + ((o.price_cents || 0) - (o.amount_paid_cents || 0)),
    0
  );
  const overdue = allOrders.filter(o => o.status !== "picked_up" && o.due_date && o.due_date < todayStr).length;

  // Same "due within the next 7 days" boundary already used on the Orders page.
  const weekFromNow = new Date();
  weekFromNow.setDate(weekFromNow.getDate() + 7);
  const { year: wy, month: wm, day: wd } = easternDateParts(weekFromNow);
  const weekFromNowStr = `${wy}-${String(wm).padStart(2, "0")}-${String(wd).padStart(2, "0")}`;
  const dueThisWeek = allOrders.filter(o => o.status !== "picked_up" && o.due_date && o.due_date >= todayStr && o.due_date <= weekFromNowStr).length;

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const { year: ty, month: tm, day: td } = easternDateParts(tomorrow);
  const tomorrowStr = `${ty}-${String(tm).padStart(2, "0")}-${String(td).padStart(2, "0")}`;

  const pickedUpOrderIdsThisMonth = new Set((pickupEventsThisMonth || []).map((e: any) => e.order_id));
  const salesThisMonthCents = allOrders
    .filter(o => pickedUpOrderIdsThisMonth.has(o.id))
    .reduce((sum, o) => sum + (o.price_cents || 0), 0);

  const remainingPickets = (picketPurchases || []).reduce((sum: number, p: any) => sum + (p.remaining_quantity || 0), 0);
  // No per-business picket threshold exists anywhere yet (unlike products,
  // which have their own configurable low_stock_threshold) — 50 is a
  // reasonable default warning line, using the same red/green convention
  // already used on the Products page. Easy to make configurable later.
  const PICKET_LOW_STOCK_THRESHOLD = 50;
  const isPicketsLow = remainingPickets <= PICKET_LOW_STOCK_THRESHOLD;

  // --- Quote metrics ---
  const allQuotes = quotes || [];
  const quotesAwaitingSend = allQuotes.filter(q => q.status === "draft").length;
  const quotesAwaitingResponse = allQuotes.filter(q => q.status === "sent" || q.status === "viewed").length;
  const quotesExpiringSoon = allQuotes.filter(q =>
    !["accepted", "declined"].includes(q.status) &&
    q.expiration_date >= todayStr && q.expiration_date <= weekFromNowStr
  ).length;
  const quotesExpired = allQuotes.filter(q =>
    !["accepted", "declined"].includes(q.status) && q.expiration_date < todayStr
  ).length;
  const quotesWithFinalOutcome = allQuotes.filter(q => q.status === "accepted" || q.status === "declined");
  const acceptedQuotes = allQuotes.filter(q => q.status === "accepted");
  const quoteConversionRate = quotesWithFinalOutcome.length > 0
    ? Math.round((acceptedQuotes.length / quotesWithFinalOutcome.length) * 100)
    : null;
  const totalQuotedValueCents = allQuotes
    .filter(q => q.status !== "declined")
    .reduce((sum, q) => sum + (q.total_cents || 0), 0);
  const acceptedQuoteValueCents = acceptedQuotes.reduce((sum, q) => sum + (q.total_cents || 0), 0);

  // --- Today's Tasks — six independent checklists, not one combined
  // list. An order can appear in more than one section on purpose (an
  // order that's overdue AND unpaid genuinely needs attention for both
  // reasons) — this is meant to be read like a shop-floor task list,
  // not a single ranked feed. ---
  const overdueOrders = allOrders.filter(o => o.status !== "picked_up" && o.due_date && o.due_date < todayStr);
  // Glue needs at least 24 hours to dry — anything due for pickup
  // tomorrow needs to be built today to be ready in time.
  const buildTodayOrders = allOrders.filter(o => o.status !== "picked_up" && o.due_date === tomorrowStr);
  const dueTodayOrders = allOrders.filter(o => o.status !== "picked_up" && o.due_date === todayStr);
  const readyForPickupOrders = allOrders.filter(o => o.status === "ready_for_pickup" && o.fulfillment_method !== "delivery");
  const readyForDeliveryOrders = allOrders.filter(o => o.status === "ready_for_pickup" && o.fulfillment_method === "delivery");
  const waitingOnCustomerTaskOrders = allOrders.filter(o => waitingOnCustomerOrderIds.has(o.id));
  const outstandingBalanceTaskOrders = waitingOnPaymentOrders;

  const lowInventoryProducts = (products || []).filter((p: any) => (p.stock_quantity ?? 0) <= (p.low_stock_threshold ?? 0));

  // Revenue summary — reuses the same order lists already computed
  // above for Today's Tasks (ready-for-pickup, outstanding balance)
  // rather than a second pass over allOrders for the same thing.
  const revenueWaitingForPickupCents = readyForPickupOrders.reduce((sum, o: any) => sum + Math.max(0, (o.price_cents || 0) - (o.amount_paid_cents || 0)), 0);
  const revenueOverdueCents = overdueOrders.reduce((sum, o: any) => sum + Math.max(0, (o.price_cents || 0) - (o.amount_paid_cents || 0)), 0);
  const weekFromNowForRevenueStr = addDaysToDateStr(todayStr, 7);
  const revenueScheduledThisWeekCents = allOrders
    .filter(o => o.status !== "picked_up" && o.due_date && o.due_date >= todayStr && o.due_date <= weekFromNowForRevenueStr)
    .reduce((sum: number, o: any) => sum + Math.max(0, (o.price_cents || 0) - (o.amount_paid_cents || 0)), 0);

  const anyTasks =
    overdueOrders.length > 0 ||
    buildTodayOrders.length > 0 ||
    dueTodayOrders.length > 0 ||
    readyForPickupOrders.length > 0 ||
    waitingOnCustomerTaskOrders.length > 0 ||
    outstandingBalanceTaskOrders.length > 0 ||
    (unrespondedQuoteRequests || []).length > 0 ||
    lowInventoryProducts.length > 0;

  // --- Status mix — a lightweight visual indicator built entirely from
  // data already fetched above, no charting library, no new data. ---
  const activeOrders = allOrders.filter(o => o.status !== "picked_up");
  const statusCounts: Record<string, number> = {};
  activeOrders.forEach(o => { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });
  const statusMix = Object.entries(statusCounts).sort((a, b) => b[1] - a[1]);

  const recentOrders = allOrders.slice(0, 8);

  const latestMessageByOrder = new Map<string, any>();
  (recentMessages || []).forEach((m: any) => {
    if (!latestMessageByOrder.has(m.order_id)) latestMessageByOrder.set(m.order_id, m);
  });
  const recentConversations = Array.from(latestMessageByOrder.values()).slice(0, 5);


  // Pure display-only split of the exact same lowInventoryProducts
  // array already computed above — not a new query or a new filter
  // definition, just partitioning the existing results so "out of
  // stock" and "low stock" can be shown as two distinct, clearly
  // labeled groups instead of one undifferentiated list.
  const outOfStockProducts = lowInventoryProducts.filter((p: any) => (p.stock_quantity ?? 0) <= 0);
  const lowStockProducts = lowInventoryProducts.filter((p: any) => (p.stock_quantity ?? 0) > 0);
  const inventoryAlertCount = lowInventoryProducts.length + (isPicketsLow ? 1 : 0);

  // Sum of exactly the 7 values shown in the Needs Attention strip
  // below — nothing new calculated here, just a total of numbers
  // already computed above, so this can never disagree with the
  // cards it's labeling.
  const needsAttentionCount =
    overdueOrders.length +
    outstandingBalanceTaskOrders.length +
    waitingOnCustomerTaskOrders.length +
    (unrespondedQuoteRequests || []).length +
    (pendingFaqCount || 0) +
    (pendingReviewsCount || 0) +
    inventoryAlertCount;

  return (
    <div className="bg-cream/40 -m-8 p-8 min-h-full">
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Dashboard</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">Your daily command center — today's priorities first.</p>

      <PendingInventoryBatches batches={pendingBatches} />

      {/* ============================================================
          1. NEEDS ATTENTION — everything requiring action, first.
          The strip below is a quick-glance, all-clickable summary;
          the itemized lists underneath give the actual detail (which
          orders, which customers) for anything that needs it. Ready
          for Pickup keeps its itemized list here too, since notifying
          a waiting customer is a genuine action item — its count is
          also shown once more in Today's Business as a KPI snapshot,
          not a duplicate display of the same list. ============ */}
      <div className="flex items-center gap-2 mb-3">
        <h2 className="font-display text-lg text-[#1E3A5F]">Needs Attention</h2>
        {needsAttentionCount > 0 && (
          <span className="text-xs font-semibold text-white bg-ember px-2 py-0.5 rounded-full">{needsAttentionCount}</span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-4">
        <Link href="/admin/orders?filter=overdue" className="bg-white border-2 border-ember/30 rounded-xl shadow-sm p-3 text-center hover:border-ember/60 transition-colors">
          <div className="text-xl font-display text-ember">{overdueOrders.length}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">Overdue</div>
        </Link>
        <Link href="/admin/orders?filter=waiting_payment" className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-3 text-center hover:border-[#1E3A5F]/30 transition-colors">
          <div className="text-xl font-display text-amber">{outstandingBalanceTaskOrders.length}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">Payments Waiting</div>
          {outstandingBalanceCents > 0 && (
            <div className="text-[10px] text-amber/70 mt-0.5">${(outstandingBalanceCents / 100).toFixed(2)} owed</div>
          )}
        </Link>
        <Link href="/admin/orders?filter=waiting_customer" className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-3 text-center hover:border-[#1E3A5F]/30 transition-colors">
          <div className="text-xl font-display text-[#1E3A5F]">{waitingOnCustomerTaskOrders.length}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">Waiting on Customer</div>
        </Link>
        <Link href="/admin/quotes?tab=requests" className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-3 text-center hover:border-[#1E3A5F]/30 transition-colors">
          <div className="text-xl font-display text-[#1E3A5F]">{(unrespondedQuoteRequests || []).length}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">New Quote Requests</div>
        </Link>
        <Link href="/admin/faq" className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-3 text-center hover:border-[#1E3A5F]/30 transition-colors">
          <div className="text-xl font-display text-[#1E3A5F]">{pendingFaqCount || 0}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">New Questions</div>
        </Link>
        <Link href="/admin/reviews" className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-3 text-center hover:border-[#1E3A5F]/30 transition-colors">
          <div className="text-xl font-display text-[#1E3A5F]">{pendingReviewsCount || 0}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">Pending Reviews</div>
        </Link>
        <a href="#inventory" className={`bg-white border rounded-xl shadow-sm p-3 text-center transition-colors ${inventoryAlertCount > 0 ? "border-ember/30 hover:border-ember/60" : "border-[#1E3A5F]/10 hover:border-[#1E3A5F]/30"}`}>
          <div className={`text-xl font-display ${inventoryAlertCount > 0 ? "text-ember" : "text-sage"}`}>{inventoryAlertCount}</div>
          <div className="text-[10px] text-[#1E3A5F]/50 uppercase tracking-wide">Inventory Alerts</div>
        </a>
      </div>

      <div className="mb-10 sm:mb-8">
        {!anyTasks && (
          <div className="bg-white border border-[#1E3A5F]/10 rounded-xl overflow-hidden shadow-sm">
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-10">
              <div className="w-12 h-12 rounded-full bg-sage/15 flex items-center justify-center">
                <Icon name="check-circle" className="w-7 h-7 text-sage" />
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-[#1E3A5F]">You're all caught up</p>
                <p className="text-xs text-[#1E3A5F]/50 mt-0.5">Nothing overdue, unpaid, or waiting on anyone right now.</p>
              </div>
            </div>
          </div>
        )}

        <TaskSection emoji="🔴" title="Overdue Orders" orders={overdueOrders} />
        <TaskSection emoji="🛠️" title="Build Today (pickup tomorrow — glue needs 24hrs)" orders={buildTodayOrders} />
        <TaskSection emoji="📅" title="Due Today" orders={dueTodayOrders} />
        <TaskSection emoji="🚚" title="Ready for Pickup" orders={readyForPickupOrders} />
        <TaskSection emoji="🚐" title="Ready for Delivery" orders={readyForDeliveryOrders} />
        <TaskSection emoji="💬" title="Waiting on Customer" orders={waitingOnCustomerTaskOrders} />
        <TaskSection emoji="💰" title="Outstanding Balance" orders={outstandingBalanceTaskOrders} showBalance />
        <QuoteRequestTaskSection requests={unrespondedQuoteRequests || []} />
        <PendingReviewsTaskSection count={pendingReviewsCount || 0} />
        <PendingFaqTaskSection count={pendingFaqCount || 0} />
      </div>

      {/* ============================================================
          2. TODAY'S BUSINESS — the 5 requested KPIs, plus the existing
          revenue breakdown (same $ figures as before, now grouped here
          since a dollar-value snapshot is very much a "today's
          business" concern). ============ */}
      <h2 className="font-display text-lg text-[#1E3A5F] mb-3">Today's Business</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-4">
        <SummaryCard label="New orders" value={newOrders} href="/admin/orders?filter=new" icon="box" tint="bg-[#1E3A5F]/10 text-[#1E3A5F]" />
        <SummaryCard label="In production" value={inProduction} href="/admin/orders?filter=in_production" icon="hammer" tint="bg-amber/20 text-amber" />
        <SummaryCard label="Ready for pickup" value={readyForPickup} color="text-sage" href="/admin/orders?filter=ready_pickup" icon="check-circle" tint="bg-sage/15 text-sage" />
        <SummaryCard label="Due this week" value={dueThisWeek} href="/admin/orders?filter=due_week" icon="clock-alert" tint="bg-amber/20 text-amber" />
        <SummaryCard label="Sales this month" value={`$${(salesThisMonthCents / 100).toFixed(2)}`} color="text-sage" href="/admin/reports" icon="trending-up" tint="bg-sage/15 text-sage" />
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4">
        <SummaryCard
          label={`Orders in ${year}`}
          value={ordersThisYear.length}
          subValue={`${completedThisYear} picked up / delivered`}
          href="/admin/orders"
          icon="layers"
          tint="bg-[#1E3A5F]/10 text-[#1E3A5F]"
        />
        <SummaryCard
          label="Invoice to pickup / delivery"
          value={avgDaysToFinish === null ? "—" : `${avgDaysToFinish.toFixed(1)} days`}
          subValue={completedThisYear ? `average over ${completedThisYear} order${completedThisYear === 1 ? "" : "s"} in ${year}` : `no finished orders in ${year} yet`}
          icon="clock-alert"
          tint="bg-amber/20 text-amber"
        />
      </div>

      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-4 mb-10 sm:mb-8">
        <div className="text-xs font-semibold text-[#1E3A5F]/50 uppercase tracking-wide mb-2">Revenue Snapshot</div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Link href="/admin/orders?filter=ready_pickup" className="hover:opacity-70">
            <div className="text-lg font-display text-sage">${(revenueWaitingForPickupCents / 100).toFixed(0)}</div>
            <div className="text-[9px] text-[#1E3A5F]/50 uppercase">Waiting Pickup</div>
          </Link>
          <Link href="/admin/orders?filter=due_week" className="hover:opacity-70">
            <div className="text-lg font-display text-[#1E3A5F]">${(revenueScheduledThisWeekCents / 100).toFixed(0)}</div>
            <div className="text-[9px] text-[#1E3A5F]/50 uppercase">This Week</div>
          </Link>
          <Link href="/admin/orders?filter=overdue" className="hover:opacity-70">
            <div className="text-lg font-display text-ember">${(revenueOverdueCents / 100).toFixed(0)}</div>
            <div className="text-[9px] text-[#1E3A5F]/50 uppercase">Overdue</div>
          </Link>
        </div>
      </div>

      {/* ============================================================
          3. PRODUCTION — materials readiness, the status-mix breakdown
          (both already computed exactly as before, just relocated
          here), and a direct link to the Production Queue. ============ */}
      <h2 className="font-display text-lg text-[#1E3A5F] mb-3">Production</h2>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <Link href="/admin/material-planning" className={`bg-white border-2 rounded-xl shadow-sm p-4 hover:opacity-90 transition-opacity ${materialsNeeded.requirements.some(r => (r.shortQuantity ?? 0) > 0) ? "border-ember/40" : "border-sage/30"}`}>
          <div className="text-xs font-semibold text-[#1E3A5F]/50 uppercase tracking-wide mb-1">Materials Needed</div>
          {materialsNeeded.requirements.filter(r => (r.shortQuantity ?? 0) > 0).length === 0 ? (
            <div className="text-sm font-semibold text-sage">Enough on hand for all active orders</div>
          ) : (
            <div className="space-y-1">
              {materialsNeeded.requirements.filter(r => (r.shortQuantity ?? 0) > 0).slice(0, 3).map((r: any) => (
                <div key={r.materialType} className="text-sm font-semibold text-ember">Need {r.shortQuantity} more {r.materialType}</div>
              ))}
            </div>
          )}
        </Link>

        <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-sm text-[#1E3A5F]/70">
            <span>{buildTodayOrders.length} to build today</span>
            <span>{dueTodayOrders.length} due today</span>
          </div>
          <Link
            href="/admin/queue"
            className="mt-3 inline-block text-center bg-[#1E3A5F] text-white px-4 py-2 rounded-md text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            View Production Queue →
          </Link>
        </div>
      </div>

      {activeOrders.length > 0 && (
        <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-4 mb-10 sm:mb-8 shadow-sm">
          <div className="text-xs text-[#1E3A5F]/50 uppercase tracking-wide mb-2">Active orders by stage ({activeOrders.length})</div>
          <div className="flex h-3 rounded-full overflow-hidden mb-2">
            {statusMix.map(([status, count]) => (
              <div
                key={status}
                className={statusColor(status).split(" ")[0]}
                style={{ width: `${(count / activeOrders.length) * 100}%` }}
                title={`${STATUS_MIX_LABELS[status] || status}: ${count}`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#1E3A5F]/60">
            {statusMix.map(([status, count]) => (
              <span key={status} className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${statusColor(status).split(" ")[0]}`} />
                {STATUS_MIX_LABELS[status] || status} ({count})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ============================================================
          4. UPCOMING PICKUPS — same pickupAppointmentsThisWeek data
          and empty-state message already used before, now given its
          own full-width section instead of one column in a 3-up row. */}
      <h2 className="font-display text-lg text-[#1E3A5F] mb-3">Upcoming Pickups</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-4 mb-10 sm:mb-8">
        {(pickupAppointmentsThisWeek || []).length === 0 ? (
          <p className="text-sm text-[#1E3A5F]/50 text-center py-4">No pickups scheduled in the next 7 days yet.</p>
        ) : (
          <div className="divide-y divide-[#1E3A5F]/10">
            {(pickupAppointmentsThisWeek || []).map((a: any) => (
              <Link key={a.id} href={`/admin/orders/${a.orders?.id}`} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 hover:opacity-70 transition-opacity">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1E3A5F] truncate">{a.orders?.profiles?.full_name || "Unknown"}</div>
                  <div className="text-xs text-[#1E3A5F]/50 truncate">{a.orders?.title}</div>
                </div>
                <span className="text-xs text-[#1E3A5F]/60 flex-shrink-0">
                  {new Date(a.appointment_date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · {a.appointment_time}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* ============================================================
          5. INVENTORY — the same lowInventoryProducts array as before,
          now clearly split into Out of Stock vs Low Stock for display,
          plus cedar pickets (moved here from the old general summary
          grid, same calculation). This is the one place the full
          product list appears — no longer repeated at the bottom too. */}
      <h2 id="inventory" className="font-display text-lg text-[#1E3A5F] mb-3 scroll-mt-4">Inventory</h2>
      <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm overflow-hidden mb-10 sm:mb-8">
        <div className="p-4 border-b border-[#1E3A5F]/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-sm text-[#1E3A5F]/70">Cedar pickets remaining: </span>
            <span className={`text-sm font-bold ${isPicketsLow ? "text-ember" : "text-sage"}`}>{remainingPickets}</span>
          </div>
          <Link href="/admin/products" className="border border-[#1E3A5F] text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap">
            View Inventory
          </Link>
        </div>

        {outOfStockProducts.length === 0 && lowStockProducts.length === 0 && !isPicketsLow ? (
          <p className="px-4 py-8 text-center text-sm text-[#1E3A5F]/50">Everything's well stocked.</p>
        ) : (
          <div>
            {outOfStockProducts.length > 0 && (
              <div className="px-4 pt-3 pb-1 text-xs font-bold text-ember uppercase tracking-wide">Out of Stock</div>
            )}
            {outOfStockProducts.map((p: any) => (
              <Link key={p.id} href="/admin/products" className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#1E3A5F]/10 hover:bg-cream/60 transition-colors">
                <span className="text-sm font-semibold text-[#1E3A5F] truncate">{p.name}</span>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-ember/20 text-ember flex-shrink-0">Out of Stock</span>
              </Link>
            ))}

            {lowStockProducts.length > 0 && (
              <div className="px-4 pt-3 pb-1 text-xs font-bold text-amber uppercase tracking-wide">Low Stock</div>
            )}
            {lowStockProducts.map((p: any) => (
              <Link key={p.id} href="/admin/products" className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#1E3A5F]/10 hover:bg-cream/60 transition-colors">
                <span className="text-sm font-semibold text-[#1E3A5F] truncate">{p.name}</span>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber/20 text-amber flex-shrink-0">{p.stock_quantity ?? 0} left</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* ============================================================
          6. QUOTES — same 7 summary cards and calculations as before,
          unchanged, just repositioned. ============ */}
      <div className="mb-10 sm:mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg text-[#1E3A5F]">Quotes</h2>
          <a href="/admin/quotes?tab=quotes" className="text-xs font-semibold text-[#1E3A5F] hover:underline">View all quotes →</a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2 sm:gap-3">
          <SummaryCard compact label="Awaiting send" value={quotesAwaitingSend} href="/admin/quotes?tab=quotes" icon="box" tint="bg-[#1E3A5F]/10 text-[#1E3A5F]" />
          <SummaryCard compact label="Awaiting response" value={quotesAwaitingResponse} href="/admin/quotes?tab=quotes" icon="clock-alert" tint="bg-amber/20 text-amber" />
          <SummaryCard
            compact
            label="Expiring soon"
            value={quotesExpiringSoon}
            color={quotesExpiringSoon > 0 ? "text-ember" : "text-sage"}
            href="/admin/quotes?tab=quotes"
            icon="clock-alert"
            tint={quotesExpiringSoon > 0 ? "bg-ember/15 text-ember" : "bg-sage/15 text-sage"}
          />
          <SummaryCard
            compact
            label="Expired"
            value={quotesExpired}
            color={quotesExpired > 0 ? "text-ember" : "text-sage"}
            href="/admin/quotes?tab=quotes"
            icon="clock-alert"
            tint={quotesExpired > 0 ? "bg-ember/15 text-ember" : "bg-sage/15 text-sage"}
          />
          <SummaryCard
            compact
            label="Conversion rate"
            value={quoteConversionRate == null ? "—" : `${quoteConversionRate}%`}
            color="text-sage"
            href="/admin/quotes?tab=quotes"
            icon="trending-up"
            tint="bg-sage/15 text-sage"
          />
          <SummaryCard compact label="Total quoted value" value={`$${(totalQuotedValueCents / 100).toFixed(2)}`} href="/admin/quotes?tab=quotes" icon="box" tint="bg-[#1E3A5F]/10 text-[#1E3A5F]" />
          <SummaryCard compact label="Accepted quote value" value={`$${(acceptedQuoteValueCents / 100).toFixed(2)}`} color="text-sage" href="/admin/quotes?tab=quotes" icon="trending-up" tint="bg-sage/15 text-sage" />
        </div>
      </div>

      {/* ============================================================
          7. RECENT ACTIVITY — Recent Orders, Recent Messages, Recent
          Quote Requests, all unchanged. Low Inventory Alerts is not
          repeated a third time here — the same data now lives once,
          clearly, in the Inventory section above. ============ */}
      <h2 className="font-display text-lg text-[#1E3A5F] mb-3">Recent Activity</h2>

      <SectionCard title="Recent orders" count={recentOrders.length}>
        {recentOrders.map(o => {
          const balanceCents = (o.price_cents || 0) - (o.amount_paid_cents || 0);
          return (
            <div key={o.id} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 sm:gap-3 px-4 py-2.5 sm:py-3.5 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/40 transition-colors">
              <div className="min-w-0 flex-1">
                <Link href={`/admin/orders/${o.id}`} className="text-sm font-semibold text-[#1E3A5F] hover:underline">
                  {productLabel(o.product_type as ProductType)} — {o.title}
                </Link>
                <div className="text-xs text-[#1E3A5F]/60 mt-0.5">
                  <Link href={`/admin/customers/${o.customer_id}`} className="hover:underline hover:text-[#1E3A5F]">
                    {o.profiles?.full_name}
                  </Link>
                  {o.due_date && ` · Due ${formatCalendarDate(o.due_date)}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${statusColor(o.status)}`}>
                  {statusLabel(o.product_type as ProductType, o.status, o.fulfillment_method)}
                </span>
                <span className={`text-sm font-bold whitespace-nowrap ${balanceCents > 0 ? "text-ember" : "text-sage"}`}>
                  ${(balanceCents / 100).toFixed(2)} due
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Link
                    href={`/admin/orders/${o.id}`}
                    className="border border-[#1E3A5F] text-[#1E3A5F] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap"
                  >
                    Open order
                  </Link>
                  <SendInvoiceButton orderId={o.id} />
                  <SendStatusEmailButton orderId={o.id} />
                </div>
              </div>
            </div>
          );
        })}
        {recentOrders.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-[#1E3A5F]/50">No orders yet.</p>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8 sm:mt-6">
        <SectionCard title="Recent messages" emptyText="No conversations yet." emptyIcon="message">
          {recentConversations.map((m: any) => {
            const order = m.orders;
            return (
              <Link key={m.order_id} href={`/admin/orders/${m.order_id}`} className="flex items-center justify-between px-4 py-2 sm:py-3 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/60 transition-colors">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1E3A5F] truncate">
                    {order?.profiles?.full_name || "Unknown"} — {order ? order.title : "Order"}
                  </div>
                  <div className="text-xs text-[#1E3A5F]/60 truncate">
                    {m.sender_role === "admin" ? "You: " : ""}{m.body}
                  </div>
                </div>
                <div className="text-xs font-mono text-[#1E3A5F]/40 whitespace-nowrap ml-2">
                  {new Date(m.created_at).toLocaleDateString()}
                </div>
              </Link>
            );
          })}
        </SectionCard>

        <SectionCard title="Recent quote requests" emptyText="No quote requests yet." emptyIcon="message">
          {(recentQuotes || []).map((q: any) => (
            <Link key={q.id} href="/admin/quotes" className="flex items-center justify-between px-4 py-2 sm:py-3 border-t border-[#1E3A5F]/10 first:border-0 hover:bg-cream/60 transition-colors">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#1E3A5F] truncate">{q.name}</div>
                <div className="text-xs text-[#1E3A5F]/60 truncate">{q.description}</div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                {!q.responded && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-ember/20 text-ember">New</span>}
                <div className="text-xs font-mono text-[#1E3A5F]/40 whitespace-nowrap">
                  {new Date(q.created_at).toLocaleDateString()}
                </div>
              </div>
            </Link>
          ))}
        </SectionCard>
      </div>
    </div>
  );
}
