// Turns the three Wave exports (invoices + payments, invoice line items,
// customers) into a plan: which customers to create, which orders to create
// (with items, discounts and payments) and what invoice number each gets.
//
// Pure: no database, no network, so it can run in the browser for the
// preview and again on the server for the real import (the server never
// trusts a plan sent by the browser — it rebuilds it from the same files).

import { parseMoney } from "./csvParse";

export type Parsed = { headers: string[]; rows: Record<string, string>[] };
export type WaveFiles = { invoices?: Parsed | null; items?: Parsed | null; customers?: Parsed | null };

export const SALES_TAX = 0.06;
export const FIRST_INVOICE_NUMBER = 1100;
export const IMPORT_MARK = "Imported from Wave invoice #";

// ---- helpers ---------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function get(row: Record<string, string>, ...names: string[]): string {
  const keys = Object.keys(row);
  for (const n of names) {
    const k = keys.find(h => norm(h) === norm(n));
    if (k !== undefined) return (row[k] ?? "").trim();
  }
  return "";
}
const cents = (v: string): number | null => {
  const m = parseMoney(v);
  return m == null ? null : Math.round(m * 100);
};
// Whole-dollar snap: Wave rounds odd, and every real price here is a whole
// dollar, so anything within 5 cents of a whole dollar is a rounding artifact.
function snap(c: number): number {
  const whole = Math.round(c / 100) * 100;
  return Math.abs(c - whole) <= 5 ? whole : c;
}
const dateOnly = (s: string) => (s || "").slice(0, 10);

export function titleCase(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

// "48x18x30 cedar planter" / "36x18x18 Cedar planter box" / "72x18x18" ->
// the same product name the site's own Products list uses.
export function normalizeItemTitle(raw: string): string {
  const t = titleCase(raw);
  const m = t.match(/^(\d+x\d+x\d+)\s*(?:cedar\s+)?(?:plan[tn]er)?(?:\s+box)?$/i);
  if (m) return `${m[1].toLowerCase()} Cedar Planter Box`;
  return t;
}

export function mapPaymentMethod(method: string, memo: string): "cash" | "card" | "check" | "venmo" | "zelle" | null {
  const m = (method || "").toLowerCase();
  const memoL = (memo || "").toLowerCase();
  if (/venmo/.test(memoL)) return "venmo";
  if (/zelle/.test(memoL)) return "zelle";
  if (m === "cash") return "cash";
  if (m === "cheque" || m === "check") return "check";
  if (/card|credit|debit/.test(m)) return "card";
  return null;
}

// Which kind of Wave file is this? (so you can drop all of them at once)
export function classifyFile(p: Parsed): "items" | "invoices" | "customers" | "unknown" {
  const h = p.headers.map(norm);
  if (h.includes("itemname") && h.includes("invoicenumber")) return "items";
  if (h.includes("invoicenumber") && h.includes("invoicetotal")) return "invoices";
  if (h.includes("company") || h.includes("billingaddress1") || (h.includes("firstname") && h.includes("lastname"))) return "customers";
  return "unknown";
}

// ---- the plan --------------------------------------------------------

export type PlannedLine = { title: string; qty: number; unitCents: number; note: string | null; kind: "item" | "delivery" | "discount" };
export type PlannedPayment = { cents: number; method: string | null; reference: string | null; date: string };
export type PlannedOrder = {
  wave: string;
  date: string; // yyyy-mm-dd
  customer: string;
  totalCents: number;
  waveTotalCents: number;
  lines: PlannedLine[];
  payments: PlannedPayment[];
  invoiceNumber: number;
  hasDelivery: boolean;
  flags: string[]; // human-readable notes shown in the preview
};
export type PlannedCustomer = { name: string; address: string | null; email: string | null; phone: string | null };
export type Plan = {
  customers: PlannedCustomer[];
  skippedCustomers: { name: string; reason: string }[];
  orders: PlannedOrder[];
  totalCents: number;
  warnings: string[];
  errors: string[];
};

const DISCOUNT_NAMES: Record<string, string> = { "36": "Qty Discount", "45": "Qty discount", "52": "Wrong Price Gave", "74": "Discount" };

export function planWaveImport(files: WaveFiles): Plan {
  const warnings: string[] = [];
  const errors: string[] = [];
  const empty: Plan = { customers: [], skippedCustomers: [], orders: [], totalCents: 0, warnings, errors };
  if (!files.invoices || files.invoices.rows.length === 0) {
    errors.push("Add the invoices file (invoice data and payments) first.");
    return empty;
  }

  // 1. Invoices: the first row per invoice number carries the totals, extra rows are extra payments.
  type Inv = { wave: string; customer: string; date: string; totalCents: number; payments: PlannedPayment[] };
  const invoices = new Map<string, Inv>();
  for (const r of files.invoices.rows) {
    const wave = get(r, "Invoice Number");
    if (!wave) continue;
    let inv = invoices.get(wave);
    const total = cents(get(r, "Invoice Total"));
    if (!inv) {
      if (total == null) continue;
      inv = { wave, customer: get(r, "Customer Name"), date: dateOnly(get(r, "Invoice Date")), totalCents: total, payments: [] };
      invoices.set(wave, inv);
    }
    const pay = cents(get(r, "Payment Amount"));
    if (pay != null && pay > 0) {
      inv.payments.push({
        cents: pay,
        method: mapPaymentMethod(get(r, "Payment Method"), get(r, "Payment Memo")),
        reference: get(r, "Payment Memo") || null,
        date: dateOnly(get(r, "Payment Date")) || dateOnly(get(r, "Last Payment Date")) || inv.date
      });
    }
  }

  // 2. Line items by invoice number.
  type RawItem = { title: string; qty: number; preTaxCents: number; withTaxCents: number | null; taxCents: number; note: string | null; isDelivery: boolean };
  const itemsBy = new Map<string, RawItem[]>();
  const itemsInvoiceTotals = new Map<string, number>();
  if (files.items) {
    for (const r of files.items.rows) {
      const wave = get(r, "Invoice Number");
      const name = get(r, "Item Name");
      if (!wave || !name) continue;
      const tot = cents(get(r, "Invoice Total"));
      if (tot != null) itemsInvoiceTotals.set(wave, tot);
      const arr = itemsBy.get(wave) || [];
      arr.push({
        title: name,
        qty: Math.max(1, Math.round(parseMoney(get(r, "Quantity")) ?? 1)),
        preTaxCents: cents(get(r, "Item Total")) ?? 0,
        withTaxCents: cents(get(r, "Item Total with Taxes")),
        taxCents: cents(get(r, "Taxes Amount")) ?? 0,
        note: get(r, "Description") || null,
        isDelivery: /^delivery/i.test(name)
      });
      itemsBy.set(wave, arr);
    }
  } else {
    warnings.push("No line items file added, so each order will show one line with the invoice total.");
  }

  // 3. Build the orders.
  const orders: PlannedOrder[] = [];
  for (const inv of Array.from(invoices.values())) {
    const flags: string[] = [];
    const waveTotal = inv.totalCents;
    const total = snap(waveTotal);
    if (total !== waveTotal) flags.push(`Total rounded from $${(waveTotal / 100).toFixed(2)} to $${(total / 100).toFixed(2)}`);

    const raw = itemsBy.get(inv.wave) || [];
    const lines: PlannedLine[] = [];
    if (raw.length === 0) {
      lines.push({ title: files.items ? `Order from Wave invoice #${inv.wave}` : `Order from Wave invoice #${inv.wave}`, qty: 1, unitCents: total, note: null, kind: "item" });
      if (files.items) flags.push("No items found for this invoice, so it shows one line with the total");
    } else {
      const itemTotal = itemsInvoiceTotals.get(inv.wave);
      if (itemTotal != null && itemTotal !== waveTotal) flags.push("Invoice total in the items file doesn't match the invoices file");
      for (const it of raw) {
        // Prices on your site include tax. Planters were taxed, delivery was not.
        let gross = it.isDelivery ? it.preTaxCents : snap(Math.round(it.preTaxCents * (1 + SALES_TAX)));
        let qty = it.qty;
        let title = it.isDelivery ? "Delivery fee" : normalizeItemTitle(it.title);
        let note = it.note;
        if (gross % qty !== 0) {
          // Can't split evenly into whole-cent unit prices: keep the exact line total on one unit.
          title = `${title} (×${qty})`;
          qty = 1;
        }
        lines.push({ title, qty, unitCents: gross / qty, note, kind: it.isDelivery ? "delivery" : "item" });
      }
      const sum = lines.reduce((a, l) => a + l.qty * l.unitCents, 0);
      const diff = sum - total;
      if (diff > 0) {
        if (diff <= 2) {
          // a cent or two of rounding: absorb into the biggest line
          const big = lines.filter(l => l.kind === "item").sort((a, b) => b.qty * b.unitCents - a.qty * a.unitCents)[0] || lines[0];
          if (big.qty === 1) big.unitCents -= diff; else lines.push({ title: "Rounding", qty: 1, unitCents: -diff, note: null, kind: "discount" });
        } else {
          lines.push({ title: DISCOUNT_NAMES[inv.wave] || "Discount", qty: 1, unitCents: -diff, note: null, kind: "discount" });
          flags.push(`Discount of $${(diff / 100).toFixed(2)} added so the items add up to the total`);
        }
      } else if (diff < 0) {
        if (diff >= -2) {
          const big = lines.filter(l => l.kind === "item")[0] || lines[0];
          if (big.qty === 1) big.unitCents -= diff; else lines.push({ title: "Rounding", qty: 1, unitCents: -diff, note: null, kind: "item" });
        } else {
          flags.push(`Items add up to $${(sum / 100).toFixed(2)} but the invoice total is $${(total / 100).toFixed(2)}; the invoice total is used`);
          lines.push({ title: "Adjustment", qty: 1, unitCents: -diff, note: null, kind: "item" });
        }
      }
    }

    // Payments: should add up to the total; fix a stray cent on the last one.
    let payments = inv.payments.map(p => ({ ...p }));
    if (payments.length === 0) {
      flags.push("No payment found, so it is recorded as paid in full on the invoice date");
      payments = [{ cents: total, method: null, reference: null, date: inv.date }];
    }
    const paySum = payments.reduce((a, p) => a + p.cents, 0);
    if (paySum !== total) {
      const d = total - paySum;
      if (Math.abs(d) <= 5) payments[payments.length - 1].cents += d;
      else flags.push(`Payments add up to $${(paySum / 100).toFixed(2)} but the total is $${(total / 100).toFixed(2)}`);
    }

    orders.push({
      wave: inv.wave, date: inv.date, customer: inv.customer, totalCents: total, waveTotalCents: waveTotal,
      lines, payments, invoiceNumber: 0, hasDelivery: lines.some(l => l.kind === "delivery"), flags
    });
  }

  // 4. Invoice numbers: oldest first, starting at 1100.
  orders.sort((a, b) => a.date.localeCompare(b.date) || Number(a.wave) - Number(b.wave));
  orders.forEach((o, i) => { o.invoiceNumber = FIRST_INVOICE_NUMBER + i; });

  // 5. Customers: only people who have an invoice.
  const customers: PlannedCustomer[] = [];
  const skippedCustomers: { name: string; reason: string }[] = [];
  const invoiceNames = new Set(orders.map(o => o.customer.trim().toLowerCase()).filter(Boolean));
  const byName = new Map<string, { c: PlannedCustomer; created: string }>();
  if (files.customers) {
    for (const r of files.customers.rows) {
      const first = get(r, "firstName"), last = get(r, "lastName");
      const name = ([first, last].filter(Boolean).join(" ") || get(r, "company") || get(r, "name")).trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (/^test\b/i.test(name)) { skippedCustomers.push({ name, reason: "test customer" }); continue; }
      if (!invoiceNames.has(key)) { skippedCustomers.push({ name, reason: "no invoice" }); continue; }
      const addr = [get(r, "billingAddress1"), get(r, "billingCity"), [get(r, "billingProvince"), get(r, "billingPostalCode")].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
      const cand: PlannedCustomer = { name, address: addr, email: get(r, "email") || null, phone: get(r, "phone") || get(r, "mobile") || null };
      const created = get(r, "createdAt");
      const prev = byName.get(key);
      // Same name twice (e.g. Joanne Vega): keep the newest row.
      if (!prev || created > prev.created) {
        if (prev) warnings.push(`"${name}" is in the customers file twice; the newer one is used.`);
        byName.set(key, { c: cand, created });
      } else warnings.push(`"${name}" is in the customers file twice; the newer one is used.`);
    }
    byName.forEach(v => customers.push(v.c));
  }
  // Anyone on an invoice but missing from the customers file still gets created.
  const have = new Set(customers.map(c => c.name.toLowerCase()));
  const seen = new Set<string>();
  for (const o of orders) {
    const k = o.customer.trim().toLowerCase();
    if (!k || have.has(k) || seen.has(k)) continue;
    seen.add(k);
    customers.push({ name: o.customer.trim(), address: null, email: null, phone: null });
    warnings.push(`"${o.customer}" is on an invoice but not in the customers file; created with just a name.`);
  }
  customers.sort((a, b) => a.name.localeCompare(b.name));

  if (orders.some(o => !o.customer)) errors.push("Some invoices have no customer name.");
  const totalCents = orders.reduce((a, o) => a + o.totalCents, 0);
  return { customers, skippedCustomers, orders, totalCents, warnings: Array.from(new Set(warnings)), errors };
}

// "2026-04-13" -> a timestamp at noon Eastern (17:00Z never changes the calendar day in the US).
export function stampFor(date: string): string {
  return `${date}T17:00:00.000Z`;
}

// The title the site would give a multi-item order ("A + 2 more items").
export function orderTitleFor(lines: PlannedLine[]): { title: string; sizeDetails: string | null; quantity: number } {
  const product = lines.filter(l => l.kind === "item");
  const title = product.length > 0 ? product : lines;
  const first = title[0];
  const t = title.length === 1 ? first.title : `${first.title} + ${title.length - 1} more item${title.length - 1 === 1 ? "" : "s"}`;
  return { title: t, sizeDetails: title.length === 1 ? first.note : null, quantity: lines.filter(l => l.kind === "item").reduce((a, l) => a + l.qty, 0) || 1 };
}
