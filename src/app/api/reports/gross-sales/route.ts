import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDateRange, fmtEasternNow, MONTH_FULL } from "@/lib/reportDates";

const SALES_TAX_RATE = 0.06; // Michigan

// Gross sales report for taxes: what you took in, with the sales tax taken out (that money
// goes to the state), and NOTHING else taken out: no lumber, parts or other costs.
export async function GET(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: adminProfile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (adminProfile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const period = req.nextUrl.searchParams.get("period") || "this_year";
  const gb = req.nextUrl.searchParams.get("groupBy");
  const groupBy: "order" | "customer" | "item" = gb === "customer" || gb === "item" ? gb : "order";
  let range;
  try {
    range = getDateRange(period, new Date(), req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to"));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message === "Unknown period" ? "Invalid period" : e?.message || "Invalid period" }, { status: 400 });
  }
  const admin = createAdminClient();

  let q = admin.from("order_status_history").select("order_id, created_at").eq("status", "picked_up").lt("created_at", range.end.toISOString());
  if (range.start) q = q.gte("created_at", range.start.toISOString());
  const { data: events, error: evErr } = await q;
  if (evErr) return NextResponse.json({ error: evErr.message }, { status: 400 });

  const pickedAt = new Map<string, string>();
  (events || []).forEach((e: any) => { if (!pickedAt.has(e.order_id) || e.created_at < pickedAt.get(e.order_id)!) pickedAt.set(e.order_id, e.created_at); });
  const ids = Array.from(pickedAt.keys());

  const orders: any[] = [];
  const exempt: Record<string, number> = {};
  const itemsByOrder: Record<string, { name: string; qty: number; cents: number; exempt: boolean }[]> = {};
  const invoiceOf: Record<string, string> = {};
  // Fetch in chunks so long lifetimes don't make the request too big.
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [{ data: o }, { data: items }, { data: inv }] = await Promise.all([
      admin.from("orders").select("id, title, price_cents, quantity, is_demo, profiles:customer_id(full_name)").in("id", chunk),
      admin.from("order_items").select("order_id, title, unit_price_cents, quantity, tax_exempt, products:product_id(name)").in("order_id", chunk),
      admin.from("invoices").select("order_id, invoice_number, invoice_year").in("order_id", chunk)
    ]);
    (o || []).forEach((r: any) => { if (!r.is_demo) orders.push(r); });
    (items || []).forEach((it: any) => {
      const cents = (it.unit_price_cents || 0) * (it.quantity || 1);
      if (it.tax_exempt) exempt[it.order_id] = (exempt[it.order_id] || 0) + cents;
      (itemsByOrder[it.order_id] ||= []).push({ name: it.products?.name || it.title || "Untitled", qty: it.quantity || 1, cents, exempt: !!it.tax_exempt });
    });
    (inv || []).forEach((v: any) => { invoiceOf[v.order_id] = `${v.invoice_year ?? ""}-${v.invoice_number}`; });
  }

  const eastern = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const rows = orders.map(o => {
    const total = (o.price_cents || 0) / 100;
    const ex = (exempt[o.id] || 0) / 100;
    const gross = (total - ex) / (1 + SALES_TAX_RATE) + ex;
    return { id: o.id, when: pickedAt.get(o.id)!, invoice: invoiceOf[o.id] || "", customer: o.profiles?.full_name || o.title || "", total, tax: total - gross, gross };
  }).sort((a, b) => a.when.localeCompare(b.when));

  const sum = (f: (r: typeof rows[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totalPaid = sum(r => r.total), totalTax = sum(r => r.tax), totalGross = sum(r => r.gross);

  // Month by month.
  const monthly = new Map<string, { label: string; paid: number; tax: number; gross: number }>();
  for (const r of rows) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(new Date(r.when));
    const y = Number(parts.find(p => p.type === "year")!.value), m = Number(parts.find(p => p.type === "month")!.value);
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const cur = monthly.get(key) || { label: `${MONTH_FULL[m - 1]} ${y}`, paid: 0, tax: 0, gross: 0 };
    cur.paid += r.total; cur.tax += r.tax; cur.gross += r.gross;
    monthly.set(key, cur);
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const NAVY = rgb(0.1176, 0.2275, 0.3725), WHITE = rgb(1, 1, 1), GRAY = rgb(0.4, 0.4, 0.4), EMBER = rgb(0.85, 0.376, 0.227), LINE = rgb(0.85, 0.85, 0.85);
  const W = 612, H = 792;
  let page = doc.addPage([W, H]);
  const money = (n: number) => `$${n.toFixed(2)}`;
  const right = (text: string, x: number, y: number, size: number, f = font, color = NAVY) => page.drawText(text, { x: x - f.widthOfTextAtSize(text, size), y, size, font: f, color });

  page.drawRectangle({ x: 0, y: H - 90, width: W, height: 90, color: NAVY });
  page.drawText("Sunrise Wood Creations LLC", { x: 40, y: H - 45, size: 20, font: bold, color: WHITE });
  page.drawText("Gross sales report (for taxes)", { x: 40, y: H - 68, size: 12, font, color: WHITE });
  let y = H - 120;
  page.drawText(`Period: ${range.label}`, { x: 40, y, size: 12, font: bold, color: NAVY }); y -= 16;
  page.drawText(`Downloaded: ${fmtEasternNow(new Date())}`, { x: 40, y, size: 9, font, color: GRAY }); y -= 28;

  const line = (label: string, value: string, color = NAVY, big = false) => {
    page.drawText(label, { x: 40, y, size: big ? 12 : 10, font: bold, color: NAVY });
    right(value, W - 40, y, big ? 12 : 10, bold, color);
    y -= big ? 22 : 18;
  };
  line("Customers paid (includes sales tax):", money(totalPaid));
  line("Sales tax collected (goes to the state):", `-${money(totalTax)}`, EMBER);
  page.drawLine({ start: { x: 40, y: y + 12 }, end: { x: W - 40, y: y + 12 }, thickness: 1, color: NAVY });
  line("GROSS SALES (nothing else taken out):", money(totalGross), NAVY, true);
  page.drawText("No lumber, parts or other costs are subtracted. Only the sales tax is removed, because it", { x: 40, y, size: 8, font, color: GRAY }); y -= 11;
  page.drawText(`isn't your income. ${rows.length} order${rows.length === 1 ? "" : "s"}, counted on the day each was picked up or delivered.`, { x: 40, y, size: 8, font, color: GRAY }); y -= 26;

  function ensure(space: number) {
    if (y < 60 + space) { page = doc.addPage([W, H]); y = H - 60; }
  }
  if (monthly.size > 1) {
    page.drawText("By month", { x: 40, y, size: 11, font: bold, color: NAVY }); y -= 16;
    page.drawText("Month", { x: 40, y, size: 9, font: bold, color: NAVY });
    right("Paid", 380, y, 9, bold); right("Sales tax", 460, y, 9, bold); right("Gross sales", W - 40, y, 9, bold); y -= 14;
    for (const m of Array.from(monthly.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1])) {
      ensure(20);
      page.drawText(m.label, { x: 40, y, size: 9, font, color: NAVY });
      right(money(m.paid), 380, y, 9); right(money(m.tax), 460, y, 9); right(money(m.gross), W - 40, y, 9); y -= 14;
    }
    y -= 14;
  }

  if (groupBy !== "order") {
    // One row per customer, or per item. Sales tax comes off each line the same way as everywhere else.
    const groups = new Map<string, { name: string; count: number; paid: number; tax: number; gross: number }>();
    const add = (name: string, count: number, paid: number, tax: number, gross: number) => {
      const g = groups.get(name) || { name, count: 0, paid: 0, tax: 0, gross: 0 };
      g.count += count; g.paid += paid; g.tax += tax; g.gross += gross;
      groups.set(name, g);
    };
    const itemLine = (name: string, count: number, paid: number, exempt: boolean) => {
      const gross = exempt ? paid : paid / (1 + SALES_TAX_RATE);
      add(name, count, paid, paid - gross, gross);
    };
    for (const r of rows) {
      if (groupBy === "customer") { add(r.customer || "Unknown customer", 1, r.total, r.tax, r.gross); continue; }
      const o = orders.find(x => x.id === r.id)!;
      const its = itemsByOrder[r.id];
      if (its && its.length) its.forEach(it => itemLine(it.name, it.qty, it.cents / 100, it.exempt));
      else itemLine(o.title || "Untitled", o.quantity || 1, (o.price_cents || 0) / 100, false);
    }
    ensure(60);
    page.drawText(groupBy === "customer" ? "By customer" : "By item", { x: 40, y, size: 11, font: bold, color: NAVY }); y -= 16;
    const head = () => {
      page.drawText(groupBy === "customer" ? "Customer" : "Item", { x: 40, y, size: 9, font: bold, color: NAVY });
      right(groupBy === "customer" ? "Orders" : "Qty", 300, y, 9, bold);
      right("Paid", 390, y, 9, bold); right("Sales tax", 470, y, 9, bold); right("Gross", W - 40, y, 9, bold);
      y -= 14;
    };
    head();
    for (const g of Array.from(groups.values()).sort((a, b) => b.gross - a.gross)) {
      if (y < 60) { page = doc.addPage([W, H]); y = H - 60; head(); }
      page.drawText(g.name.slice(0, 44), { x: 40, y, size: 8, font, color: NAVY });
      right(String(g.count), 300, y, 8); right(money(g.paid), 390, y, 8); right(money(g.tax), 470, y, 8); right(money(g.gross), W - 40, y, 8);
      y -= 12;
    }
    if (groups.size === 0) page.drawText("No sales found for this period.", { x: 40, y, size: 10, font, color: GRAY });
    const bytes2 = await doc.save();
    return new NextResponse(Buffer.from(bytes2), {
      status: 200,
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="gross-sales-by-${groupBy}-${range.tag}.pdf"` }
    });
  }

  ensure(60);
  page.drawText("Every order", { x: 40, y, size: 11, font: bold, color: NAVY }); y -= 16;
  const header = () => {
    page.drawLine({ start: { x: 40, y: y + 12 }, end: { x: W - 40, y: y + 12 }, thickness: 1, color: LINE });
    page.drawText("Date", { x: 40, y, size: 9, font: bold, color: NAVY });
    page.drawText("Invoice", { x: 100, y, size: 9, font: bold, color: NAVY });
    page.drawText("Customer", { x: 160, y, size: 9, font: bold, color: NAVY });
    right("Paid", 400, y, 9, bold); right("Sales tax", 470, y, 9, bold); right("Gross", W - 40, y, 9, bold);
    y -= 14;
  };
  header();
  for (const r of rows) {
    if (y < 60) { page = doc.addPage([W, H]); y = H - 60; header(); }
    page.drawText(eastern(r.when), { x: 40, y, size: 8, font, color: NAVY });
    page.drawText(r.invoice, { x: 100, y, size: 8, font, color: NAVY });
    page.drawText(r.customer.slice(0, 30), { x: 160, y, size: 8, font, color: NAVY });
    right(money(r.total), 400, y, 8); right(money(r.tax), 470, y, 8); right(money(r.gross), W - 40, y, 8);
    y -= 12;
  }
  if (rows.length === 0) page.drawText("No sales found for this period.", { x: 40, y, size: 10, font, color: GRAY });

  const bytes = await doc.save();
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="gross-sales-${range.tag}.pdf"` }
  });
}
