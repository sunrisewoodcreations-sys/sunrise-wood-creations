import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin, loadAllTxns, audit } from "@/lib/cashServer";

// Records are never deleted. "Void" keeps the record (and its receipts) but removes it from all totals.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const { reason, restore } = await req.json().catch(() => ({}));
  const all = await loadAllTxns(auth.admin);
  const t = all.find(x => x.id === params.id);
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (restore) {
    if (!t.voided_at) return NextResponse.json({ ok: true });
    await auth.admin.from("cash_transactions").update({ voided_at: null, void_reason: null, updated_at: new Date().toISOString() }).eq("id", t.id);
    await audit(auth.admin, t.id, "restored", auth.user!.id, {});
    return NextResponse.json({ ok: true });
  }
  if (t.voided_at) return NextResponse.json({ ok: true });
  const text = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (!text) return NextResponse.json({ error: "Please give a short reason." }, { status: 400 });
  if (t.txn_type === "withdrawal" && all.some(x => !x.voided_at && x.original_txn_id === t.id)) {
    return NextResponse.json({ error: "Deposits or adjustments are linked to this withdrawal. Void or unlink those first." }, { status: 400 });
  }
  await auth.admin.from("cash_transactions").update({ voided_at: new Date().toISOString(), void_reason: text, updated_at: new Date().toISOString() }).eq("id", t.id);
  await audit(auth.admin, t.id, "voided", auth.user!.id, { reason: text });
  return NextResponse.json({ ok: true });
}
