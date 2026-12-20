import assert from "node:assert/strict";
import { CashTxn, periodSummary, outstandingList, reportRange, checkLink, withdrawalState } from "../src/lib/cash";

let n = 0;
function t(p: Partial<CashTxn>): CashTxn {
  n++;
  return { id: `id${n}`, txn_code: `CASH-${n}`, txn_date: "2026-12-19", txn_type: "withdrawal", amount_cents: 50000, bank_name: "Huntington", account_name: "Personal checking",
    account_class: "personal", destination_account: null, destination_class: null, purpose: null, cash_location: "home", accounting_class: "unclassified", notes: null,
    reference: null, original_txn_id: null, voided_at: null, void_reason: null, created_at: `2026-12-19T00:00:0${n % 10}Z`, updated_at: "", ...p } as CashTxn;
}
function test(label: string, fn: () => void) { try { fn(); console.log("PASS ", label); } catch (e: any) { console.error("FAIL ", label, "\n   ", e.message); process.exitCode = 1; } }

// The spec's example: Dec 19 2026 withdraw $500; Feb 2027 deposit $500 back.
const w = t({ id: "W", txn_code: "CASH-W" });
const d = t({ id: "D", txn_type: "deposit", txn_date: "2027-02-10", original_txn_id: "W" });
const all = [w, d];

test("2026: withdrawals $500, deposits $0, still outstanding at year end", () => {
  const s = periodSummary(all, "2026-01-01", "2026-12-31");
  assert.equal(s.withdrawals, 50000); assert.equal(s.deposits, 0);
  assert.equal(s.openingOutstanding, 0); assert.equal(s.closingOutstanding, 50000);
});
test("2027: withdrawals $0, deposits $500, $500 carried in and $0 left", () => {
  const s = periodSummary(all, "2027-01-01", "2027-12-31");
  assert.equal(s.withdrawals, 0); assert.equal(s.deposits, 50000);
  assert.equal(s.openingOutstanding, 50000); assert.equal(s.openingItems[0].withdrawal.txn_date, "2026-12-19");
  assert.equal(s.closingOutstanding, 0); assert.equal(s.depositsAgainstEarlierWithdrawals, 50000);
});
test("lifetime: withdrawals $500, deposits $500, outstanding $0", () => {
  const s = periodSummary(all, null, null);
  assert.equal(s.withdrawals, 50000); assert.equal(s.deposits, 50000); assert.equal(s.closingOutstanding, 0);
});
test("before the deposit date it is still outstanding; carried withdrawal is not a new withdrawal", () => {
  assert.equal(outstandingList(all, "2027-01-31")[0].remaining, 50000);
  assert.equal(periodSummary(all, "2027-01-01", "2027-01-31").withdrawalCount, 0);
});
test("partial deposits across years: $300 returned leaves $200 carried forward", () => {
  const p = [w, t({ id: "D1", txn_type: "deposit", txn_date: "2027-02-10", amount_cents: 30000, original_txn_id: "W" })];
  const s27 = periodSummary(p, "2027-01-01", "2027-12-31");
  assert.equal(s27.closingOutstanding, 20000);
  const s28 = periodSummary(p, "2028-01-01", "2028-12-31");
  assert.equal(s28.openingOutstanding, 20000); assert.equal(s28.closingOutstanding, 20000);
  assert.equal(withdrawalState(w, p).status, "partial");
});
test("three partial deposits ($200+$150+$150) reconcile the $500", () => {
  const p = [w, ...[20000, 15000, 15000].map((a, i) => t({ id: `P${i}`, txn_type: "deposit", txn_date: `2027-0${i + 1}-05`, amount_cents: a, original_txn_id: "W" }))];
  const st = withdrawalState(w, p);
  assert.equal(st.deposited, 50000); assert.equal(st.remaining, 0); assert.equal(st.status, "reconciled");
});
test("period identity: opening + withdrawals - applied = closing", () => {
  const p = [w, t({ id: "W2", txn_date: "2027-03-01", amount_cents: 10000 }), t({ id: "D1", txn_type: "deposit", txn_date: "2027-04-01", amount_cents: 25000, original_txn_id: "W" }), t({ id: "A1", txn_type: "adjustment", txn_date: "2027-05-01", amount_cents: 5000, original_txn_id: "W2" })];
  const s = periodSummary(p, "2027-01-01", "2027-12-31");
  assert.equal(s.openingOutstanding + s.withdrawals - 25000 - 5000, s.closingOutstanding);
  assert.equal(s.closingOutstanding, 50000 - 25000 + 10000 - 5000);
});
test("voided transactions are ignored everywhere", () => {
  const p = [w, t({ id: "DV", txn_type: "deposit", txn_date: "2027-02-10", original_txn_id: "W", voided_at: "2027-02-11" })];
  assert.equal(periodSummary(p, null, null).deposits, 0); assert.equal(periodSummary(p, null, null).closingOutstanding, 50000);
});
test("personal and business totals are separate", () => {
  const p = [w, t({ id: "B", account_class: "business", account_name: "Business checking", amount_cents: 20000 })];
  const s = periodSummary(p, "2026-01-01", "2026-12-31");
  assert.equal(s.byClass.personal.withdrawals, 50000); assert.equal(s.byClass.business.withdrawals, 20000); assert.equal(s.byAccount.length, 2);
});
test("can't over-deposit, can't deposit before the withdrawal, duplicates flagged", () => {
  const first = t({ id: "D1", txn_type: "deposit", txn_date: "2027-02-10", amount_cents: 30000, original_txn_id: "W" });
  const base = [w, first];
  const next = (o: any) => ({ txn_type: "deposit" as const, txn_date: "2027-03-01", amount_cents: 20000, original_txn_id: "W", account_class: "personal" as const, bank_name: "Huntington", account_name: "Personal checking", ...o });
  assert.equal(checkLink(base, next({})), null);
  assert.ok(checkLink(base, next({ amount_cents: 20001 }))?.includes("still outstanding"));
  assert.ok(checkLink(base, next({ txn_date: "2026-12-01" }))?.includes("before the withdrawal"));
  assert.ok(checkLink(base, next({ txn_date: "2027-02-10", amount_cents: 30000 }))); // over + duplicate
  assert.ok(checkLink([w, t({ id: "D2", txn_type: "deposit", txn_date: "2027-02-10", amount_cents: 10000, original_txn_id: "W" })], next({ txn_date: "2027-02-10", amount_cents: 10000 }))?.includes("duplicate"));
  assert.equal(checkLink(base, next({ txn_date: "2027-02-10", amount_cents: 10000 }), true), null);
});
test("year to date stops today; past years are full", () => {
  assert.equal(reportRange(2026, "ytd", "2026-12-20").to, "2026-12-20");
  assert.equal(reportRange(2025, "ytd", "2026-12-20").to, "2025-12-31");
  assert.equal(reportRange(2026, "full", "2026-12-20").to, "2026-12-31");
});
