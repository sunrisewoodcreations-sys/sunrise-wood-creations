import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin, loadAllTxns, cleanTxn, audit } from "@/lib/cashServer";
import { checkLink, withdrawalState, fmtCents } from "@/lib/cash";

// Edit a transaction. Every change is written to the audit log with the old and new values.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const body = await req.json().catch(() => ({}));
  const all = await loadAllTxns(auth.admin);
  const current = all.find(t => t.id === params.id);
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (current.voided_at) return NextResponse.json({ error: "This transaction is voided and can't be edited." }, { status: 400 });

  const { values, error } = cleanTxn(body, true);
  if (error || !values) return NextResponse.json({ error }, { status: 400 });
  delete values.txn_type; // the type of a record never changes; void and re-enter instead
  if (current.txn_type === "withdrawal") values.original_txn_id = null;

  const next = { ...current, ...values } as any;
  if (current.txn_type === "withdrawal") {
    const st = withdrawalState(current, all);
    if (next.amount_cents < st.applied) return NextResponse.json({ error: `${fmtCents(st.applied)} has already been deposited or adjusted against this withdrawal, so the amount can't go lower than that.` }, { status: 400 });
    const firstLinked = st.linked.filter(l => l.txn_type !== "transfer")[0];
    if (firstLinked && next.txn_date > firstLinked.txn_date) return NextResponse.json({ error: `A deposit on ${firstLinked.txn_date} is linked to this withdrawal, so its date can't be later than that.` }, { status: 400 });
  } else if (next.original_txn_id) {
    const problem = checkLink(all, next, !!body.allowDuplicate);
    if (problem) return NextResponse.json({ error: problem, duplicate: problem.startsWith("Looks like a duplicate") }, { status: 400 });
  }

  const changes: Record<string, { from: any; to: any }> = {};
  for (const k of Object.keys(values)) if ((current as any)[k] !== values[k]) changes[k] = { from: (current as any)[k], to: values[k] };
  if (!Object.keys(changes).length) return NextResponse.json({ ok: true, unchanged: true });

  const { data, error: dbErr } = await auth.admin.from("cash_transactions").update({ ...values, updated_at: new Date().toISOString() }).eq("id", params.id).select("*").single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  await audit(auth.admin, params.id, "edited", auth.user!.id, { changes });
  return NextResponse.json({ ok: true, transaction: data });
}
