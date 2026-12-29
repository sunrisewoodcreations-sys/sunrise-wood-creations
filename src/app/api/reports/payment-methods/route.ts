import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadPaymentMethodSummary } from "@/lib/paymentMethods";
import { buildPaymentMethodsPdf } from "@/lib/paymentMethodsPdf";


// Sales by payment method for one year, as a one-page PDF or a CSV you can open in Excel.
export async function GET(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (p?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const s = await loadPaymentMethodSummary(supabase, year);

  if (req.nextUrl.searchParams.get("format") === "csv") {
    const lines = [["Payment method", "Orders paid this way", "Number of payments", "Collected", "Share of money collected"],
      ...s.rows.map(r => [r.label, r.orders, r.payments, r.dollars.toFixed(2), `${(r.share * 100).toFixed(1)}%`]),
      ["Total", s.totalOrders, s.rows.reduce((n, r) => n + r.payments, 0), s.totalCollected.toFixed(2), ""],
      ["Orders with a balance still owed", s.unpaidOrders, "", s.unpaidDollars.toFixed(2), ""]];
    const csv = lines.map(r => r.map(v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\r\n");
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sales-by-payment-method-${year}.csv"` } });
  }

  const doc = await buildPaymentMethodsPdf(s, year);
  return new NextResponse(Buffer.from(await doc.save()), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="sales-by-payment-method-${year}.pdf"` } });
}
