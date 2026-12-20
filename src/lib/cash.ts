// Cash Management math. Pure functions only (no database), so the same numbers feed the screens,
// printable records, PDFs and CSVs, and can be tested with plain data.
//
// How carryforward works: a withdrawal is never "closed out" by the calendar. Its remaining amount is always
//   withdrawal amount - (deposits + adjustments linked to it, dated on or before the day you are looking at).
// So a $500 withdrawal on Dec 19, 2026 is automatically "opening outstanding" for 2027 (it was made before
// Jan 1 and not yet returned), it keeps its original date, and it is never counted as a new 2027 withdrawal.

export type TxnType = "withdrawal" | "deposit" | "transfer" | "adjustment";
export type AccountClass = "personal" | "business";

export type AccountingClass =
  | "unclassified" | "personal_cash_movement" | "owners_draw" | "owners_contribution"
  | "business_cash_transfer" | "business_income" | "business_expense" | "refund_reimbursement";

export const ACCOUNTING_CLASSES: { value: AccountingClass; label: string }[] = [
  { value: "unclassified", label: "Not decided yet" },
  { value: "personal_cash_movement", label: "Personal cash movement" },
  { value: "owners_draw", label: "Owner's draw" },
  { value: "owners_contribution", label: "Owner contribution" },
  { value: "business_cash_transfer", label: "Business cash transfer" },
  { value: "business_income", label: "Business income" },
  { value: "business_expense", label: "Business expense" },
  { value: "refund_reimbursement", label: "Refund or reimbursement" }
];

export const TYPE_LABEL: Record<TxnType, string> = {
  withdrawal: "Withdrawal", deposit: "Deposit", transfer: "Cash transfer", adjustment: "Adjustment"
};

export function accountingLabel(v: string | null | undefined): string {
  return ACCOUNTING_CLASSES.find(c => c.value === v)?.label || "Not decided yet";
}

export type CashTxn = {
  id: string;
  txn_code: string;
  txn_date: string; // YYYY-MM-DD
  txn_type: TxnType;
  amount_cents: number;
  bank_name: string | null;
  account_name: string | null;
  account_class: AccountClass;
  destination_account: string | null;
  destination_class: AccountClass | null;
  purpose: string | null;
  cash_location: string | null;
  accounting_class: AccountingClass;
  notes: string | null;
  reference: string | null;
  original_txn_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  updated_at: string;
};

export const isActive = (t: CashTxn) => !t.voided_at;

export function accountLabel(t: Pick<CashTxn, "bank_name" | "account_name">): string {
  const parts = [t.bank_name, t.account_name].map(s => (s || "").trim()).filter(Boolean);
  return parts.length ? parts.join(" – ") : "(no account)";
}

export function fmtCents(cents: number): string {
  const neg = cents < 0;
  return `${neg ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

export function todayEastern(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.UTC(+fromDate.slice(0, 4), +fromDate.slice(5, 7) - 1, +fromDate.slice(8, 10));
  const b = Date.UTC(+toDate.slice(0, 4), +toDate.slice(5, 7) - 1, +toDate.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

export type WithdrawalState = {
  withdrawal: CashTxn;
  deposited: number;      // linked deposits
  adjusted: number;       // linked adjustments (cash spent / written off / corrected)
  applied: number;        // deposited + adjusted
  remaining: number;      // never below 0
  status: "outstanding" | "partial" | "reconciled";
  linked: CashTxn[];      // linked deposits/adjustments/transfers, oldest first
  ageDays: number;
};

/** Where is a withdrawal on `asOf` (inclusive; null = today/all)? */
export function withdrawalState(w: CashTxn, all: CashTxn[], asOf: string | null = null): WithdrawalState {
  const linked = all
    .filter(t => isActive(t) && t.original_txn_id === w.id && (!asOf || t.txn_date <= asOf))
    .sort((a, b) => (a.txn_date + a.created_at).localeCompare(b.txn_date + b.created_at));
  const deposited = linked.filter(t => t.txn_type === "deposit").reduce((n, t) => n + t.amount_cents, 0);
  const adjusted = linked.filter(t => t.txn_type === "adjustment").reduce((n, t) => n + t.amount_cents, 0);
  const applied = deposited + adjusted;
  const remaining = Math.max(0, w.amount_cents - applied);
  const status = remaining === 0 ? "reconciled" : applied > 0 ? "partial" : "outstanding";
  return { withdrawal: w, deposited, adjusted, applied, remaining, status, linked, ageDays: daysBetween(w.txn_date, asOf || todayEastern()) };
}

/** Withdrawals still holding cash on `asOf` (inclusive; null = right now). */
export function outstandingList(all: CashTxn[], asOf: string | null = null): WithdrawalState[] {
  return all
    .filter(t => isActive(t) && t.txn_type === "withdrawal" && (!asOf || t.txn_date <= asOf))
    .map(w => withdrawalState(w, all, asOf))
    .filter(s => s.remaining > 0)
    .sort((a, b) => a.withdrawal.txn_date.localeCompare(b.withdrawal.txn_date));
}

const sum = (ts: CashTxn[]) => ts.reduce((n, t) => n + t.amount_cents, 0);

export type AccountRow = { key: string; label: string; cls: AccountClass; withdrawals: number; deposits: number; outstanding: number };

export type PeriodSummary = {
  from: string | null;
  to: string | null;
  withdrawals: number;
  deposits: number;
  adjustments: number;
  transfers: number;
  withdrawalCount: number;
  depositCount: number;
  openingOutstanding: number;          // carried in from before `from`
  openingItems: WithdrawalState[];
  closingOutstanding: number;          // still held at `to`
  closingItems: WithdrawalState[];
  depositsAgainstEarlierWithdrawals: number; // deposits made in the period against withdrawals dated before `from`
  unmatchedDeposits: number;           // deposits in the period not linked to any withdrawal
  byClass: Record<AccountClass, { withdrawals: number; deposits: number; opening: number; closing: number }>;
  byAccount: AccountRow[];
  withdrawalList: CashTxn[];
  depositList: CashTxn[];
  otherList: CashTxn[];
};

export function periodSummary(all: CashTxn[], from: string | null, to: string | null): PeriodSummary {
  const active = all.filter(isActive);
  const inRange = (t: CashTxn) => (!from || t.txn_date >= from) && (!to || t.txn_date <= to);
  const byId = new Map(active.map(t => [t.id, t]));

  const wList = active.filter(t => t.txn_type === "withdrawal" && inRange(t)).sort((a, b) => a.txn_date.localeCompare(b.txn_date));
  const dList = active.filter(t => t.txn_type === "deposit" && inRange(t)).sort((a, b) => a.txn_date.localeCompare(b.txn_date));
  const aList = active.filter(t => t.txn_type === "adjustment" && inRange(t));
  const tList = active.filter(t => t.txn_type === "transfer" && inRange(t));

  const dayBefore = from ? new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10) - 1)).toISOString().slice(0, 10) : null;
  const openingItems = from ? outstandingList(all, dayBefore) : [];
  const closingItems = outstandingList(all, to);

  const earlier = dList.filter(d => {
    const w = d.original_txn_id ? byId.get(d.original_txn_id) : null;
    return !!w && !!from && w.txn_date < from;
  });

  const byClass: PeriodSummary["byClass"] = {
    personal: { withdrawals: 0, deposits: 0, opening: 0, closing: 0 },
    business: { withdrawals: 0, deposits: 0, opening: 0, closing: 0 }
  };
  wList.forEach(t => { byClass[t.account_class].withdrawals += t.amount_cents; });
  dList.forEach(t => { byClass[t.account_class].deposits += t.amount_cents; });
  openingItems.forEach(s => { byClass[s.withdrawal.account_class].opening += s.remaining; });
  closingItems.forEach(s => { byClass[s.withdrawal.account_class].closing += s.remaining; });

  const accounts = new Map<string, AccountRow>();
  const row = (t: CashTxn) => {
    const key = `${t.account_class}|${accountLabel(t)}`;
    if (!accounts.has(key)) accounts.set(key, { key, label: accountLabel(t), cls: t.account_class, withdrawals: 0, deposits: 0, outstanding: 0 });
    return accounts.get(key)!;
  };
  wList.forEach(t => { row(t).withdrawals += t.amount_cents; });
  dList.forEach(t => { row(t).deposits += t.amount_cents; });
  closingItems.forEach(s => { row(s.withdrawal).outstanding += s.remaining; });

  return {
    from, to,
    withdrawals: sum(wList), deposits: sum(dList), adjustments: sum(aList), transfers: sum(tList),
    withdrawalCount: wList.length, depositCount: dList.length,
    openingOutstanding: openingItems.reduce((n, s) => n + s.remaining, 0), openingItems,
    closingOutstanding: closingItems.reduce((n, s) => n + s.remaining, 0), closingItems,
    depositsAgainstEarlierWithdrawals: sum(earlier),
    unmatchedDeposits: sum(dList.filter(d => !d.original_txn_id)),
    byClass,
    byAccount: Array.from(accounts.values()).sort((a, b) => a.cls.localeCompare(b.cls) || a.label.localeCompare(b.label)),
    withdrawalList: wList, depositList: dList, otherList: [...aList, ...tList].sort((a, b) => a.txn_date.localeCompare(b.txn_date))
  };
}

/** Years that have any activity, newest first (always includes this year). */
export function yearsWithActivity(all: CashTxn[], thisYear: number): number[] {
  const set = new Set<number>([thisYear]);
  all.filter(isActive).forEach(t => set.add(+t.txn_date.slice(0, 4)));
  return Array.from(set).sort((a, b) => b - a);
}

export type ReportMode = "ytd" | "full" | "lifetime";

/** Date window for a report. "ytd" stops at today for the current year; past years are always full. */
export function reportRange(year: number, mode: ReportMode, today = todayEastern()): { from: string | null; to: string | null; label: string } {
  if (mode === "lifetime") return { from: null, to: null, label: "Lifetime (all years)" };
  const thisYear = +today.slice(0, 4);
  if (mode === "ytd" && year === thisYear) return { from: `${year}-01-01`, to: today, label: `${year} year to date (through ${fmtDate(today)})` };
  return { from: `${year}-01-01`, to: `${year}-12-31`, label: `${year} full year` };
}

export type DepositFilters = { year?: number | null; from?: string | null; to?: string | null; account?: string | null; cls?: AccountClass | null };

export function filterDeposits(all: CashTxn[], f: DepositFilters): CashTxn[] {
  return all
    .filter(t => isActive(t) && t.txn_type === "deposit")
    .filter(t => !f.year || +t.txn_date.slice(0, 4) === f.year)
    .filter(t => !f.from || t.txn_date >= f.from)
    .filter(t => !f.to || t.txn_date <= f.to)
    .filter(t => !f.account || accountLabel(t) === f.account)
    .filter(t => !f.cls || t.account_class === f.cls)
    .sort((a, b) => b.txn_date.localeCompare(a.txn_date));
}

export type Problem = string;

/** Rules for linking a deposit/adjustment to a withdrawal. Returns a plain-English problem or null. */
export function checkLink(
  all: CashTxn[],
  next: { id?: string; txn_type: TxnType; txn_date: string; amount_cents: number; original_txn_id: string | null; account_class: AccountClass; bank_name?: string | null; account_name?: string | null },
  allowDuplicate = false
): Problem | null {
  if (!next.original_txn_id) return null;
  const w = all.find(t => t.id === next.original_txn_id);
  if (!w || !isActive(w)) return "That withdrawal could not be found (or was voided).";
  if (w.txn_type !== "withdrawal") return "A deposit can only be linked to a withdrawal.";
  if (next.txn_type === "withdrawal") return "A withdrawal can't be linked to another withdrawal.";
  if (next.txn_date < w.txn_date) return `That date is before the withdrawal (${fmtDate(w.txn_date)}).`;
  if (next.txn_type === "deposit" && next.account_class !== w.account_class) {
    return `This withdrawal came from a ${w.account_class} account but the deposit is marked ${next.account_class}. If that is intentional (for example personal money into the business as an owner contribution), record it as a separate deposit and don't link it, or change the classification.`;
  }
  if (next.txn_type === "transfer") return null;
  const others = all.filter(t => isActive(t) && t.original_txn_id === w.id && t.id !== next.id && (t.txn_type === "deposit" || t.txn_type === "adjustment"));
  const already = sum(others);
  if (already + next.amount_cents > w.amount_cents) {
    return `Only ${fmtCents(Math.max(0, w.amount_cents - already))} of ${w.txn_code} is still outstanding, and this is ${fmtCents(next.amount_cents)}.`;
  }
  if (!allowDuplicate) {
    const dup = others.find(t => t.txn_type === next.txn_type && t.txn_date === next.txn_date && t.amount_cents === next.amount_cents && accountLabel(t) === accountLabel(next as any));
    if (dup) return `Looks like a duplicate of ${dup.txn_code} (same date, amount and account).`;
  }
  return null;
}
