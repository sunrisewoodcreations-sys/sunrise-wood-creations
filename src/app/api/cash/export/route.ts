import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin, loadAllTxns } from "@/lib/cashServer";
import {
  CashTxn, accountLabel, accountingLabel, fmtCents, fmtDate, periodSummary, reportRange, filterDeposits,
  outstandingList, withdrawalState, TYPE_LABEL, ReportMode, AccountClass, isActive
} from "@/lib/cash";
import { buildPdf, toCsv, PdfBlock } from "@/lib/pdfTable";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const money = (c: number) => (c / 100).toFixed(2);

// kind=report (year + mode) | deposits (filters) | history (everything, optional year) | outstanding
// format=pdf | csv
export async function GET(req: NextRequest) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind") || "report";
  const format = q.get("format") === "csv" ? "csv" : "pdf";
  const all = await loadAllTxns(auth.admin);
  const byId = new Map(all.map(t => [t.id, t]));
  const codeOf = (id: string | null) => (id ? byId.get(id)?.txn_code || "" : "");
  const dateOf = (id: string | null) => (id ? fmtDate(byId.get(id)?.txn_date) : "");

  const send = async (name: string, title: string, subtitle: string, csv: any[][], blocks: PdfBlock[]) => {
    if (format === "csv") {
      return new NextResponse(toCsv(csv), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
    }
    const bytes = await buildPdf(title, subtitle, blocks);
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}.pdf"` } });
  };

  const txnRows = (list: CashTxn[]) => list.map(t => [t.txn_code, fmtDate(t.txn_date), TYPE_LABEL[t.txn_type], accountLabel(t), cap(t.account_class), fmtCents(t.amount_cents), accountingLabel(t.accounting_class), t.purpose || "", codeOf(t.original_txn_id)]);
  const txnCols = [
    { header: "ID", width: 9 }, { header: "Date", width: 9 }, { header: "Type", width: 9 }, { header: "Account", width: 19 }, { header: "Class", width: 8 },
    { header: "Amount", width: 9, align: "right" as const }, { header: "Accounting classification", width: 16 }, { header: "Purpose", width: 20 }, { header: "Linked to", width: 9 }
  ];

  if (kind === "deposits") {
    const cls = q.get("class") === "personal" || q.get("class") === "business" ? (q.get("class") as AccountClass) : null;
    const list = filterDeposits(all, { year: q.get("year") ? Number(q.get("year")) : null, from: q.get("from"), to: q.get("to"), account: q.get("account"), cls });
    const total = list.reduce((n, t) => n + t.amount_cents, 0);
    const desc = [q.get("year") ? `Year ${q.get("year")}` : "All years", q.get("from") || q.get("to") ? `${q.get("from") || "start"} to ${q.get("to") || "today"}` : "", q.get("account") || "", cls ? cap(cls) : ""].filter(Boolean).join("  |  ");
    const head = ["Deposit ID", "Deposit date", "Amount", "Destination account", "Class", "Original withdrawal ID", "Original withdrawal date", "Purpose", "Receipts attached?", "Notes"];
    const { data: atts } = await auth.admin.from("cash_attachments").select("txn_id");
    const hasAtt = new Set((atts || []).map((a: any) => a.txn_id));
    const rows = list.map(t => [t.txn_code, fmtDate(t.txn_date), fmtCents(t.amount_cents), accountLabel(t), cap(t.account_class), codeOf(t.original_txn_id) || "Not matched", dateOf(t.original_txn_id), t.purpose || "", hasAtt.has(t.id) ? "Yes" : "No", t.notes || ""]);
    return send("cash-deposits", "Cash Deposit History", desc, [head, ...list.map(t => [t.txn_code, t.txn_date, money(t.amount_cents), accountLabel(t), t.account_class, codeOf(t.original_txn_id), byId.get(t.original_txn_id || "")?.txn_date || "", t.purpose || "", hasAtt.has(t.id) ? "Yes" : "No", t.notes || ""])],
      [{ kind: "pairs", rows: [["Deposits listed", String(list.length)], ["Total deposited", fmtCents(total)]] },
       { kind: "table", columns: [{ header: "Deposit ID", width: 9 }, { header: "Date", width: 9 }, { header: "Amount", width: 9, align: "right" }, { header: "Destination account", width: 20 }, { header: "Class", width: 8 }, { header: "Original withdrawal", width: 11 }, { header: "Withdrawn on", width: 9 }, { header: "Purpose", width: 17 }, { header: "Receipt", width: 6 }], rows: rows.map(r => r.slice(0, 9)).concat(list.length ? [["TOTAL", "", fmtCents(total), "", "", "", "", "", ""]] : []), boldLast: list.length > 0 }]);
  }

  if (kind === "outstanding") {
    const items = outstandingList(all);
    const total = items.reduce((n, s) => n + s.remaining, 0);
    const head = ["Withdrawal ID", "Original date", "Original amount", "Deposited so far", "Adjusted", "Remaining", "Days outstanding", "Account", "Class", "Cash location", "Purpose"];
    return send("cash-outstanding", "Outstanding Cash", `As of ${fmtDate(new Date().toISOString().slice(0, 10))}  |  ${fmtCents(total)} outstanding`,
      [head, ...items.map(s => [s.withdrawal.txn_code, s.withdrawal.txn_date, money(s.withdrawal.amount_cents), money(s.deposited), money(s.adjusted), money(s.remaining), s.ageDays, accountLabel(s.withdrawal), s.withdrawal.account_class, s.withdrawal.cash_location || "", s.withdrawal.purpose || ""])],
      [{ kind: "pairs", rows: [["Total outstanding", fmtCents(total)], ["Personal", fmtCents(items.filter(s => s.withdrawal.account_class === "personal").reduce((n, s) => n + s.remaining, 0))], ["Business", fmtCents(items.filter(s => s.withdrawal.account_class === "business").reduce((n, s) => n + s.remaining, 0))]] },
       { kind: "table", columns: [{ header: "ID", width: 9 }, { header: "Withdrawn", width: 9 }, { header: "Original", width: 9, align: "right" }, { header: "Deposited", width: 9, align: "right" }, { header: "Remaining", width: 9, align: "right" }, { header: "Days", width: 5, align: "right" }, { header: "Account", width: 19 }, { header: "Class", width: 8 }, { header: "Where held", width: 11 }, { header: "Purpose", width: 16 }],
         rows: items.map(s => [s.withdrawal.txn_code, fmtDate(s.withdrawal.txn_date), fmtCents(s.withdrawal.amount_cents), fmtCents(s.applied), fmtCents(s.remaining), String(s.ageDays), accountLabel(s.withdrawal), cap(s.withdrawal.account_class), s.withdrawal.cash_location || "", s.withdrawal.purpose || ""]) }]);
  }

  if (kind === "history") {
    const year = q.get("year") ? Number(q.get("year")) : null;
    const list = all.filter(t => !year || +t.txn_date.slice(0, 4) === year);
    const head = ["ID", "Date", "Type", "Amount", "Bank", "Account", "Class", "Destination", "Purpose", "Cash location", "Accounting classification", "Reference", "Linked to", "Status", "Void reason", "Notes"];
    return send(`cash-history${year ? `-${year}` : ""}`, "Cash Transaction History", `${year ? `Year ${year}` : "All years"}  |  ${list.length} records (voided records included, marked)`,
      [head, ...list.map(t => [t.txn_code, t.txn_date, TYPE_LABEL[t.txn_type], money(t.amount_cents), t.bank_name || "", t.account_name || "", t.account_class, t.destination_account || "", t.purpose || "", t.cash_location || "", accountingLabel(t.accounting_class), t.reference || "", codeOf(t.original_txn_id), t.voided_at ? "VOID" : "Active", t.void_reason || "", t.notes || ""])],
      [{ kind: "table", columns: txnCols, rows: txnRows(list.filter(isActive)) }]);
  }

  // Annual / YTD / lifetime report
  const year = Number(q.get("year")) || new Date().getFullYear();
  const mode: ReportMode = q.get("mode") === "ytd" ? "ytd" : q.get("mode") === "lifetime" ? "lifetime" : "full";
  const r = reportRange(year, mode);
  const s = periodSummary(all, r.from, r.to);
  const blocks: PdfBlock[] = [
    { kind: "heading", text: "Summary" },
    { kind: "pairs", rows: [
      ...(r.from ? [["Opening outstanding (withdrawals carried in from earlier years)", fmtCents(s.openingOutstanding)] as [string, string]] : []),
      ["Total withdrawals in this period", `${fmtCents(s.withdrawals)}  (${s.withdrawalCount})`],
      ["Total deposits in this period", `${fmtCents(s.deposits)}  (${s.depositCount})`],
      ...(r.from ? [["   of which deposited against earlier-year withdrawals", fmtCents(s.depositsAgainstEarlierWithdrawals)] as [string, string]] : []),
      ["   of which not yet matched to a withdrawal", fmtCents(s.unmatchedDeposits)],
      ["Adjustments (cash accounted for another way)", fmtCents(s.adjustments)],
      ["Outstanding cash at end of period (cash on hand)", fmtCents(s.closingOutstanding)],
      ["Cash on hand right now (all years)", fmtCents(outstandingList(all).reduce((n, x) => n + x.remaining, 0))]
    ] },
    { kind: "heading", text: "Personal vs business" },
    { kind: "table", columns: [{ header: "", width: 14 }, { header: "Withdrawals", width: 14, align: "right" }, { header: "Deposits", width: 14, align: "right" }, { header: "Carried in", width: 14, align: "right" }, { header: "Outstanding at end", width: 16, align: "right" }],
      rows: (["personal", "business"] as const).map(c => [cap(c), fmtCents(s.byClass[c].withdrawals), fmtCents(s.byClass[c].deposits), fmtCents(s.byClass[c].opening), fmtCents(s.byClass[c].closing)]) },
    { kind: "heading", text: "By bank account" },
    { kind: "table", columns: [{ header: "Account", width: 30 }, { header: "Class", width: 10 }, { header: "Withdrawals", width: 14, align: "right" }, { header: "Deposits", width: 14, align: "right" }, { header: "Outstanding at end", width: 16, align: "right" }],
      rows: s.byAccount.map(a => [a.label, cap(a.cls), fmtCents(a.withdrawals), fmtCents(a.deposits), fmtCents(a.outstanding)]) }
  ];
  if (s.openingItems.length) {
    blocks.push({ kind: "heading", text: "Withdrawals carried forward from before this period (original dates kept)" });
    blocks.push({ kind: "table", columns: [{ header: "ID", width: 9 }, { header: "Original date", width: 11 }, { header: "Original amount", width: 12, align: "right" }, { header: "Outstanding at start", width: 13, align: "right" }, { header: "Account", width: 24 }, { header: "Purpose", width: 24 }],
      rows: s.openingItems.map(i => [i.withdrawal.txn_code, fmtDate(i.withdrawal.txn_date), fmtCents(i.withdrawal.amount_cents), fmtCents(i.remaining), accountLabel(i.withdrawal), i.withdrawal.purpose || ""]) });
  }
  blocks.push({ kind: "heading", text: `Withdrawals in this period (${s.withdrawalCount})` });
  blocks.push({ kind: "table", columns: txnCols, rows: txnRows(s.withdrawalList) });
  blocks.push({ kind: "heading", text: `Deposits in this period (${s.depositCount})` });
  blocks.push({ kind: "table", columns: txnCols, rows: txnRows(s.depositList) });
  if (s.otherList.length) { blocks.push({ kind: "heading", text: "Adjustments and cash transfers" }); blocks.push({ kind: "table", columns: txnCols, rows: txnRows(s.otherList) }); }
  blocks.push({ kind: "note", text: "This report documents where cash came from, where it went and when it returned. It does not decide tax treatment; the classification column records how each movement was labeled." });

  const csv: any[][] = [
    ["Section", "ID", "Date", "Type", "Amount", "Bank", "Account", "Class", "Accounting classification", "Purpose", "Linked to", "Linked withdrawal date", "Notes"],
    ...[...s.openingItems.map(i => ["Carried forward (outstanding at start)", i.withdrawal.txn_code, i.withdrawal.txn_date, "Withdrawal", money(i.remaining), i.withdrawal.bank_name || "", i.withdrawal.account_name || "", i.withdrawal.account_class, accountingLabel(i.withdrawal.accounting_class), i.withdrawal.purpose || "", "", "", `Original amount ${money(i.withdrawal.amount_cents)}`]),
      ...[...s.withdrawalList, ...s.depositList, ...s.otherList].map(t => [t.txn_type === "withdrawal" ? "Withdrawal" : t.txn_type === "deposit" ? "Deposit" : TYPE_LABEL[t.txn_type], t.txn_code, t.txn_date, TYPE_LABEL[t.txn_type], money(t.amount_cents), t.bank_name || "", t.account_name || "", t.account_class, accountingLabel(t.accounting_class), t.purpose || "", codeOf(t.original_txn_id), byId.get(t.original_txn_id || "")?.txn_date || "", t.notes || ""])],
    ["Totals", "", "", "Withdrawals", money(s.withdrawals)], ["Totals", "", "", "Deposits", money(s.deposits)], ["Totals", "", "", "Outstanding at end", money(s.closingOutstanding)]
  ];
  return send(`cash-report-${mode === "lifetime" ? "lifetime" : `${year}-${mode}`}`, `Cash Report: ${r.label}`, `Personal and business cash withdrawals, deposits and outstanding balances`, csv, blocks);
}
