import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CashTxn, AccountClass, AccountingClass, ACCOUNTING_CLASSES, TxnType } from "@/lib/cash";

// Cash records are private bookkeeping: only a real (non-demo) admin may read or change them.
export async function requireCashAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Not signed in" }, { status: 401 }) };
  const { data: p } = await supabase.from("profiles").select("role, is_demo_account").eq("id", user.id).single();
  if (p?.role !== "admin" || p?.is_demo_account) return { error: NextResponse.json({ error: "Not authorized" }, { status: 403 }) };
  return { user, admin: createAdminClient() };
}

export async function loadAllTxns(admin: ReturnType<typeof createAdminClient>): Promise<CashTxn[]> {
  const { data } = await admin.from("cash_transactions").select("*").order("txn_date", { ascending: true }).order("created_at", { ascending: true }).limit(20000);
  return (data || []) as CashTxn[];
}

const TYPES: TxnType[] = ["withdrawal", "deposit", "transfer", "adjustment"];
const CLASSES: AccountClass[] = ["personal", "business"];
const str = (v: any, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Cleans a request body into column values. Returns { error } with a plain-English message if something's off. */
export function cleanTxn(body: any, partial = false): { values?: Record<string, any>; error?: string } {
  const v: Record<string, any> = {};
  if (!partial || "txn_type" in body) {
    if (!TYPES.includes(body.txn_type)) return { error: "Choose a transaction type." };
    v.txn_type = body.txn_type;
  }
  if (!partial || "txn_date" in body) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.txn_date || "")) return { error: "Enter a valid date." };
    v.txn_date = body.txn_date;
  }
  if (!partial || "amount" in body || "amount_cents" in body) {
    const cents = body.amount_cents != null ? Math.round(Number(body.amount_cents)) : Math.round(Number(String(body.amount ?? "").replace(/[$,\s]/g, "")) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return { error: "Enter an amount greater than $0." };
    if (cents > 1_000_000_000) return { error: "That amount looks too large." };
    v.amount_cents = cents;
  }
  if (!partial || "account_class" in body) {
    if (!CLASSES.includes(body.account_class)) return { error: "Choose Personal or Business." };
    v.account_class = body.account_class;
  }
  if (!partial || "accounting_class" in body) {
    const ac = (body.accounting_class || "unclassified") as AccountingClass;
    if (!ACCOUNTING_CLASSES.some(c => c.value === ac)) return { error: "Unknown accounting classification." };
    v.accounting_class = ac;
  }
  for (const k of ["bank_name", "account_name", "destination_account", "purpose", "cash_location", "reference"]) if (!partial || k in body) v[k] = str(body[k], 200);
  if (!partial || "notes" in body) v.notes = str(body.notes, 4000);
  if (!partial || "destination_class" in body) v.destination_class = CLASSES.includes(body.destination_class) ? body.destination_class : null;
  if (!partial || "original_txn_id" in body) v.original_txn_id = typeof body.original_txn_id === "string" && body.original_txn_id ? body.original_txn_id : null;
  return { values: v };
}

export async function audit(admin: ReturnType<typeof createAdminClient>, txnId: string, action: string, actor: string, details: any) {
  await admin.from("cash_audit_log").insert({ txn_id: txnId, action, actor, details });
}
