// Server side of the Wave import. Writes customers, orders, items, payments
// and invoices straight into the database and draws each invoice PDF.
// It NEVER sends an email: it does not call issueInvoiceForOrder, the order
// emails or anything in email.ts, and the imported customers have no real
// email (so no notification could reach them anyway).

import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateInvoicePdfForOrder } from "@/lib/invoice";
import { FIRST_INVOICE_NUMBER, IMPORT_MARK, Plan, PlannedOrder, orderTitleFor, stampFor } from "@/lib/waveImport";

type Admin = ReturnType<typeof createAdminClient>;

export type RenumberEntry = { invoiceId: string; orderId: string; customer: string; from: number; to: number; year: number };

function randomPassword() {
  return Array.from({ length: 24 }, () => Math.random().toString(36)[2] || "x").join("");
}

async function customerIdsByName(admin: Admin): Promise<Map<string, string>> {
  const { data } = await admin.from("profiles").select("id, full_name").eq("role", "customer").eq("is_demo", false).limit(5000);
  const map = new Map<string, string>();
  (data || []).forEach((p: any) => { const k = String(p.full_name || "").trim().toLowerCase(); if (k && !map.has(k)) map.set(k, p.id); });
  return map;
}

// Invoices that are not from this import, in the order they were created.
// They get the numbers right after the imported ones.
export async function existingInvoicesToRenumber(admin: Admin, plan: Plan): Promise<RenumberEntry[]> {
  const { data } = await admin
    .from("invoices")
    .select("id, order_id, invoice_number, invoice_year, orders:order_id(created_at, details, profiles:customer_id(full_name))")
    .limit(5000);
  const rows = (data || []).filter((r: any) => !String(r.orders?.details || "").startsWith(IMPORT_MARK));
  rows.sort((a: any, b: any) => String(a.orders?.created_at || "").localeCompare(String(b.orders?.created_at || "")) || a.invoice_number - b.invoice_number);
  const start = FIRST_INVOICE_NUMBER + plan.orders.length;
  return rows.map((r: any, i: number) => ({
    invoiceId: r.id, orderId: r.order_id, customer: r.orders?.profiles?.full_name || "", from: r.invoice_number, to: start + i, year: r.invoice_year
  }));
}

export async function alreadyImported(admin: Admin): Promise<Set<string>> {
  const { data } = await admin.from("orders").select("details").like("details", `${IMPORT_MARK}%`).limit(5000);
  return new Set((data || []).map((o: any) => String(o.details).slice(IMPORT_MARK.length).trim()));
}

export async function stepCustomers(plan: Plan, offset: number, limit: number) {
  const admin = createAdminClient();
  const existing = await customerIdsByName(admin);
  const slice = plan.customers.slice(offset, offset + limit);
  let created = 0, found = 0;
  const problems: string[] = [];
  for (const c of slice) {
    if (existing.has(c.name.toLowerCase())) { found++; continue; }
    const placeholderEmail = `no-email-${randomUUID()}@no-account.sunrisewoodcreations.internal`;
    const { data: user, error } = await admin.auth.admin.createUser({
      email: placeholderEmail, email_confirm: true, password: randomPassword(), user_metadata: { full_name: c.name }
    });
    if (error || !user?.user) { problems.push(`${c.name}: ${error?.message || "couldn't create"}`); continue; }
    const { error: pe } = await admin.from("profiles").upsert({
      id: user.user.id, full_name: c.name, email: placeholderEmail, phone: c.phone, address: c.address ? c.address.slice(0, 300) : null,
      role: "customer", has_real_email: false,
      notify_order_updates: false, notify_invoices: false, notify_proofs: false, notify_messages: false, is_demo: false
    }, { onConflict: "id" });
    if (pe) { problems.push(`${c.name}: ${pe.message}`); continue; }
    created++;
  }
  return { created, found, problems, done: offset + slice.length >= plan.customers.length, next: offset + slice.length };
}

// Moves the existing (non-imported) invoices to their new numbers, going
// through a temporary number first so two invoices can never collide.
export async function stepRenumber(plan: Plan) {
  const admin = createAdminClient();
  const entries = (await existingInvoicesToRenumber(admin, plan)).filter(e => e.from !== e.to);
  const { data: all } = await admin.from("invoices").select("invoice_number").limit(10000);
  const taken = new Set((all || []).map((r: any) => r.invoice_number));
  const moving = new Set(entries.map(e => e.from));
  const clash = entries.filter(e => taken.has(e.to) && !moving.has(e.to));
  if (clash.length) return { ok: false as const, error: `Invoice number ${clash[0].to} is already used by another invoice.` };
  for (const e of entries) {
    const { error } = await admin.from("invoices").update({ invoice_number: 1_000_000 + e.from }).eq("id", e.invoiceId);
    if (error) return { ok: false as const, error: error.message };
  }
  for (const e of entries) {
    const { error } = await admin.from("invoices").update({ invoice_number: e.to }).eq("id", e.invoiceId);
    if (error) return { ok: false as const, error: error.message };
  }
  return { ok: true as const, moved: entries.length };
}

async function createOne(admin: Admin, o: PlannedOrder, customerId: string): Promise<{ status: "created" | "pdf_failed"; note?: string }> {
  const t = orderTitleFor(o.lines);
  const lastPay = [...o.payments].reverse().find(p => p.method) || null;
  const stamp = stampFor(o.date);
  const lastPayDate = o.payments.map(p => p.date).sort().slice(-1)[0] || o.date;

  const { data: order, error } = await admin.from("orders").insert({
    customer_id: customerId,
    product_type: "planter",
    title: t.title,
    size_details: t.sizeDetails,
    price_cents: o.totalCents,
    amount_paid_cents: o.totalCents,
    quantity: t.quantity,
    status: "picked_up",
    production_status: "completed",
    fulfillment_method: o.hasDelivery ? "delivery" : "pickup",
    payment_method: lastPay?.method || null,
    details: `${IMPORT_MARK}${o.wave}`,
    due_date: o.date,
    created_at: stamp,
    updated_at: stamp,
    stock_deducted: true,
    review_request_sent_at: new Date().toISOString(),
    is_demo: false
  }).select().single();
  if (error || !order) throw new Error(`Invoice ${o.wave}: ${error?.message || "couldn't save the order"}`);

  // Status history gets the real pickup date (the invoice's due date reads it).
  await admin.from("order_status_history").update({ created_at: stampFor(lastPayDate), changed_at: stampFor(lastPayDate) }).eq("order_id", order.id);

  const { error: ie } = await admin.from("order_items").insert(o.lines.map(l => ({
    order_id: order.id, product_type: "planter", title: l.title, size_details: l.note, quantity: l.qty, unit_price_cents: l.unitCents
  })));
  if (ie) throw new Error(`Invoice ${o.wave}: items: ${ie.message}`);

  const { error: pe } = await admin.from("order_payments").insert(o.payments.filter(p => p.cents > 0).map(p => ({
    order_id: order.id, amount_cents: p.cents, method: p.method, reference: p.reference, paid_at: stampFor(p.date)
  })));
  if (pe) throw new Error(`Invoice ${o.wave}: payments: ${pe.message}`);

  const year = Number(o.date.slice(0, 4)) || new Date().getFullYear();
  const { error: ve } = await admin.from("invoices").insert({
    order_id: order.id, invoice_number: o.invoiceNumber, invoice_year: year, paid_in_full: true
  });
  if (ve) throw new Error(`Invoice ${o.wave}: invoice number ${o.invoiceNumber}: ${ve.message}`);

  try {
    const res = await generateInvoicePdfForOrder(order, { full_name: o.customer }, { skipStockCheck: true });
    if (!res) return { status: "pdf_failed", note: `Invoice ${o.wave}: PDF not drawn` };
  } catch (e: any) {
    return { status: "pdf_failed", note: `Invoice ${o.wave}: PDF not drawn (${e?.message || "error"})` };
  }
  return { status: "created" };
}

export async function stepOrders(plan: Plan, offset: number, limit: number) {
  const admin = createAdminClient();
  const customers = await customerIdsByName(admin);
  const done = await alreadyImported(admin);
  const slice = plan.orders.slice(offset, offset + limit);
  let created = 0, skipped = 0;
  const problems: string[] = [];
  for (const o of slice) {
    if (done.has(o.wave)) { skipped++; continue; }
    const cid = customers.get(o.customer.trim().toLowerCase());
    if (!cid) { problems.push(`Invoice ${o.wave}: customer "${o.customer}" not found`); continue; }
    try {
      const r = await createOne(admin, o, cid);
      created++;
      if (r.note) problems.push(r.note);
    } catch (e: any) {
      problems.push(e?.message || `Invoice ${o.wave} failed`);
    }
  }
  return { created, skipped, problems, done: offset + slice.length >= plan.orders.length, next: offset + slice.length };
}

// Redraw the PDFs of the existing invoices that just got new numbers.
export async function stepFinish(plan: Plan) {
  const admin = createAdminClient();
  const entries = await existingInvoicesToRenumber(admin, plan);
  // Imported invoices whose PDF didn't draw the first time get another try.
  const { data: missing } = await admin
    .from("invoices")
    .select("id, order_id, invoice_number, invoice_year, orders:order_id(details, profiles:customer_id(full_name))")
    .is("pdf_url", null)
    .limit(500);
  (missing || []).forEach((m: any) => {
    if (String(m.orders?.details || "").startsWith(IMPORT_MARK)) {
      entries.push({ invoiceId: m.id, orderId: m.order_id, customer: m.orders?.profiles?.full_name || "", from: m.invoice_number, to: m.invoice_number, year: m.invoice_year });
    }
  });
  let redrawn = 0;
  const problems: string[] = [];
  for (const e of entries) {
    const { data: order } = await admin.from("orders").select("*").eq("id", e.orderId).maybeSingle();
    if (!order) continue;
    const { data: cust } = await admin.from("profiles").select("full_name, email, has_real_email").eq("id", order.customer_id).maybeSingle();
    try {
      const res = await generateInvoicePdfForOrder(order, { full_name: cust?.full_name || e.customer, email: cust?.has_real_email ? cust?.email : undefined }, { skipStockCheck: true });
      if (res) redrawn++; else problems.push(`${e.customer}: PDF not redrawn`);
    } catch (err: any) {
      problems.push(`${e.customer}: ${err?.message || "PDF not redrawn"}`);
    }
  }
  return { redrawn, problems };
}
