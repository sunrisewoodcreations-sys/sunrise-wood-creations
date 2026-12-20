import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin, loadAllTxns, cleanTxn, audit } from "@/lib/cashServer";
import { checkLink, CashTxn } from "@/lib/cash";

// Create a transaction (withdrawal, deposit, cash transfer or adjustment).
export async function POST(req: NextRequest) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  const { values, error } = cleanTxn(body);
  if (error || !values) return NextResponse.json({ error }, { status: 400 });

  if (values.txn_type === "withdrawal") values.original_txn_id = null;
  const all = await loadAllTxns(auth.admin);
  if (values.original_txn_id) {
    const problem = checkLink(all, { ...(values as any) }, !!body.allowDuplicate);
    if (problem) return NextResponse.json({ error: problem, duplicate: problem.startsWith("Looks like a duplicate") }, { status: 400 });
  } else if (values.txn_type === "deposit" && !body.allowDuplicate) {
    const dup = all.find((t: CashTxn) => !t.voided_at && t.txn_type === "deposit" && !t.original_txn_id && t.txn_date === values.txn_date && t.amount_cents === values.amount_cents && t.account_name === values.account_name && t.bank_name === values.bank_name);
    if (dup) return NextResponse.json({ error: `Looks like a duplicate of ${dup.txn_code} (same date, amount and account).`, duplicate: true }, { status: 400 });
  }

  const { data, error: dbErr } = await auth.admin.from("cash_transactions").insert({ ...values, created_by: auth.user!.id }).select("*").single();
  if (dbErr || !data) return NextResponse.json({ error: dbErr?.message || "Could not save" }, { status: 500 });
  await audit(auth.admin, data.id, "created", auth.user!.id, { values });
  return NextResponse.json({ ok: true, transaction: data });
}
