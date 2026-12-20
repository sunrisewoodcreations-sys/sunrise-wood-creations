"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CashTxn, TxnType, AccountClass, ReportMode, accountLabel, accountingLabel, fmtCents, fmtDate, filterDeposits, isActive,
  outstandingList, periodSummary, reportRange, withdrawalState, yearsWithActivity, TYPE_LABEL
} from "@/lib/cash";
import TxnForm from "./TxnForm";
import { Card, ClassBadge, IdLink, StatusBadge, TableWrap, THead, Td, Th, btnGhost, btnPrimary, inputCls, labelCls } from "./ui";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "withdrawals", label: "Withdrawals" },
  { id: "deposits", label: "Deposits" },
  { id: "outstanding", label: "Outstanding Cash" },
  { id: "reports", label: "Annual Reports" },
  { id: "history", label: "Transaction History" }
] as const;
type TabId = typeof TABS[number]["id"];

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);

type Ctx = {
  txns: CashTxn[]; attachCounts: Record<string, number>; today: string; thisYear: number; active: CashTxn[];
  open: ReturnType<typeof outstandingList>; years: number[]; accountsList: string[];
  form: { type: TxnType; preset?: string } | null; setForm: (f: { type: TxnType; preset?: string } | null) => void;
  go: (t: TabId, f?: { type: TxnType; preset?: string } | null) => void; clip: (n?: number) => JSX.Element;
};

export default function CashManager({ txns, attachCounts, today }: { txns: CashTxn[]; attachCounts: Record<string, number>; today: string }) {
  const thisYear = +today.slice(0, 4);
  const [tab, setTab] = useState<TabId>("overview");
  const [form, setForm] = useState<{ type: TxnType; preset?: string } | null>(null);

  useEffect(() => {
    const h = window.location.hash.replace("#", "") as TabId;
    if (TABS.some(t => t.id === h)) setTab(h);
  }, []);
  function go(t: TabId, f: { type: TxnType; preset?: string } | null = null) {
    setTab(t); setForm(f);
    try { window.history.replaceState(null, "", `#${t}`); } catch {}
  }

  const active = useMemo(() => txns.filter(isActive), [txns]);
  const open = useMemo(() => outstandingList(txns), [txns]);
  const years = useMemo(() => yearsWithActivity(txns, thisYear), [txns, thisYear]);
  const accountsList = useMemo(() => Array.from(new Set(active.map(accountLabel))).sort(), [active]);
  const clip = (n?: number) => (n ? <span title="Attachments" className="text-[#1E3A5F]/60">📎{n}</span> : <span className="text-[#1E3A5F]/25">–</span>);

  const c: Ctx = { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip };

  return (
    <div>
      <div role="tablist" aria-label="Cash management sections" className="flex gap-1 overflow-x-auto border-b border-[#1E3A5F]/15 mb-6 print:hidden">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
            className={`whitespace-nowrap px-3 sm:px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px ${tab === t.id ? "border-[#1E3A5F] text-[#1E3A5F]" : "border-transparent text-[#1E3A5F]/55 hover:text-[#1E3A5F]"}`}>
            {t.label}{t.id === "outstanding" && open.length > 0 ? ` (${open.length})` : ""}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview c={c} />}
      {tab === "withdrawals" && <Withdrawals c={c} />}
      {tab === "deposits" && <Deposits c={c} />}
      {tab === "outstanding" && <Outstanding c={c} />}
      {tab === "reports" && <Reports c={c} />}
      {tab === "history" && <History c={c} />}
    </div>
  );
}


  // ---------------------------------------------------------------- Overview
function Overview({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const total = sum(open.map(s => s.remaining));
    const personal = sum(open.filter(s => s.withdrawal.account_class === "personal").map(s => s.remaining));
    const business = total - personal;
    const ytd = periodSummary(txns, `${thisYear}-01-01`, today);
    const life = periodSummary(txns, null, null);
    const carried = sum(open.filter(s => +s.withdrawal.txn_date.slice(0, 4) < thisYear).map(s => s.remaining));
    const unmatched = active.filter(t => t.txn_type === "deposit" && !t.original_txn_id);
    const old = open.filter(s => s.ageDays > 365);
    const recent = [...active].sort((a, b) => (b.txn_date + b.created_at).localeCompare(a.txn_date + a.created_at)).slice(0, 8);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2 print:hidden">
          <button className={btnPrimary} onClick={() => go("withdrawals", { type: "withdrawal" })}>+ Record a withdrawal</button>
          <button className={btnPrimary} onClick={() => go("deposits", { type: "deposit" })}>+ Record a deposit</button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card label="Cash on hand (outstanding)" value={fmtCents(total)} sub={`${open.length} withdrawal${open.length === 1 ? "" : "s"} not fully returned`} tone={total ? "warn" : "good"} />
          <Card label="Personal outstanding" value={fmtCents(personal)} />
          <Card label="Business outstanding" value={fmtCents(business)} />
          <Card label={`Carried in from before ${thisYear}`} value={fmtCents(carried)} sub="Original dates kept" />
          <Card label={`Withdrawn in ${thisYear}`} value={fmtCents(ytd.withdrawals)} sub={`${ytd.withdrawalCount} withdrawals`} />
          <Card label={`Deposited in ${thisYear}`} value={fmtCents(ytd.deposits)} sub={`${ytd.depositCount} deposits`} tone="good" />
          <Card label="Lifetime withdrawn" value={fmtCents(life.withdrawals)} />
          <Card label="Lifetime deposited" value={fmtCents(life.deposits)} tone="good" />
        </div>
        {(unmatched.length > 0 || old.length > 0) && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900 space-y-1">
            {unmatched.length > 0 && <p><strong>{unmatched.length} deposit{unmatched.length > 1 ? "s" : ""}</strong> ({fmtCents(sum(unmatched.map(t => t.amount_cents)))}) not matched to a withdrawal yet. <button className="underline font-semibold" onClick={() => go("deposits")}>Review</button></p>}
            {old.length > 0 && <p><strong>{old.length} withdrawal{old.length > 1 ? "s" : ""}</strong> have been outstanding for over a year ({fmtCents(sum(old.map(s => s.remaining)))}). <button className="underline font-semibold" onClick={() => go("outstanding")}>View</button></p>}
          </div>
        )}
        <section>
          <h3 className="font-display text-lg text-[#1E3A5F] mb-2">Oldest outstanding cash</h3>
          {open.length === 0 ? <p className="text-sm text-[#1E3A5F]/60">Nothing outstanding. Every withdrawal is accounted for.</p> : (
            <TableWrap min="min-w-[600px]"><THead><Th>ID</Th><Th>Withdrawn</Th><Th>Account</Th><Th right>Remaining</Th><Th right>Days</Th><Th /></THead><tbody>
              {open.slice(0, 5).map(s => (
                <tr key={s.withdrawal.id} className="border-t border-[#1E3A5F]/10">
                  <Td><IdLink t={s.withdrawal} /></Td><Td>{fmtDate(s.withdrawal.txn_date)}</Td><Td>{accountLabel(s.withdrawal)}</Td>
                  <Td right>{fmtCents(s.remaining)}</Td><Td right>{s.ageDays}</Td>
                  <Td right><button className="underline font-semibold text-[#1E3A5F]" onClick={() => go("deposits", { type: "deposit", preset: s.withdrawal.id })}>Add deposit</button></Td>
                </tr>))}
            </tbody></TableWrap>
          )}
        </section>
        <section>
          <h3 className="font-display text-lg text-[#1E3A5F] mb-2">Recent activity</h3>
          {recent.length === 0 ? <p className="text-sm text-[#1E3A5F]/60">No cash transactions yet. Record your first withdrawal to get started.</p> : (
            <TableWrap min="min-w-[600px]"><THead><Th>ID</Th><Th>Date</Th><Th>Type</Th><Th>Account</Th><Th right>Amount</Th><Th>Purpose</Th></THead><tbody>
              {recent.map(t => <tr key={t.id} className="border-t border-[#1E3A5F]/10"><Td><IdLink t={t} /></Td><Td>{fmtDate(t.txn_date)}</Td><Td>{TYPE_LABEL[t.txn_type]}</Td><Td>{accountLabel(t)}</Td><Td right>{fmtCents(t.amount_cents)}</Td><Td>{t.purpose}</Td></tr>)}
            </tbody></TableWrap>
          )}
        </section>
      </div>
    );
  }

  // ------------------------------------------------------------ Withdrawals
function Withdrawals({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const [q, setQ] = useState(""); const [cls, setCls] = useState(""); const [status, setStatus] = useState(""); const [year, setYear] = useState("");
    const rows = active.filter(t => t.txn_type === "withdrawal").map(w => withdrawalState(w, txns))
      .filter(s => (!cls || s.withdrawal.account_class === cls) && (!status || s.status === status) && (!year || s.withdrawal.txn_date.startsWith(year)))
      .filter(s => !q || `${s.withdrawal.txn_code} ${s.withdrawal.purpose} ${accountLabel(s.withdrawal)} ${s.withdrawal.notes} ${s.withdrawal.cash_location}`.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => b.withdrawal.txn_date.localeCompare(a.withdrawal.txn_date));
    return (
      <div>
        {form?.type === "withdrawal" ? <TxnForm type="withdrawal" txns={txns} onDone={() => setForm(null)} onCancel={() => setForm(null)} />
          : <button className={`${btnPrimary} mb-4 print:hidden`} onClick={() => setForm({ type: "withdrawal" })}>+ Record a withdrawal</button>}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3 print:hidden">
          <input aria-label="Search withdrawals" placeholder="Search…" className={`${inputCls} col-span-2 sm:col-span-2`} value={q} onChange={e => setQ(e.target.value)} />
          <select aria-label="Personal or business" className={inputCls} value={cls} onChange={e => setCls(e.target.value)}><option value="">Personal + business</option><option value="personal">Personal</option><option value="business">Business</option></select>
          <select aria-label="Status" className={inputCls} value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option><option value="outstanding">Outstanding</option><option value="partial">Partly returned</option><option value="reconciled">Reconciled</option></select>
          <select aria-label="Year" className={inputCls} value={year} onChange={e => setYear(e.target.value)}><option value="">All years</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
        </div>
        <TableWrap min="min-w-[860px]"><THead><Th>ID</Th><Th>Date</Th><Th>Account</Th><Th>Class</Th><Th right>Amount</Th><Th right>Returned</Th><Th right>Remaining</Th><Th>Status</Th><Th>Purpose</Th><Th>Files</Th></THead><tbody>
          {rows.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-[#1E3A5F]/50">No withdrawals match.</td></tr>}
          {rows.map(s => (
            <tr key={s.withdrawal.id} className="border-t border-[#1E3A5F]/10">
              <Td><IdLink t={s.withdrawal} /></Td><Td className="whitespace-nowrap">{fmtDate(s.withdrawal.txn_date)}</Td><Td>{accountLabel(s.withdrawal)}</Td>
              <Td><ClassBadge cls={s.withdrawal.account_class} /></Td><Td right>{fmtCents(s.withdrawal.amount_cents)}</Td><Td right>{fmtCents(s.applied)}</Td>
              <Td right className="font-semibold">{fmtCents(s.remaining)}</Td><Td><StatusBadge s={s.status} /></Td><Td>{s.withdrawal.purpose}</Td><Td>{clip(attachCounts[s.withdrawal.id])}</Td>
            </tr>))}
        </tbody></TableWrap>
      </div>
    );
  }

  // --------------------------------------------------------------- Deposits
function Deposits({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const [year, setYear] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
    const [account, setAccount] = useState(""); const [cls, setCls] = useState<"" | AccountClass>("");
    const all = filterDeposits(txns, {});
    const filtered = filterDeposits(txns, { year: year ? +year : null, from: from || null, to: to || null, account: account || null, cls: cls || null });
    const byYear = years.map(y => ({ y, v: sum(all.filter(t => +t.txn_date.slice(0, 4) === y).map(t => t.amount_cents)) })).filter(r => r.v > 0 || r.y === thisYear);
    const matched = all.filter(t => t.original_txn_id), unmatched = all.filter(t => !t.original_txn_id);
    const byAcct = Array.from(new Set(all.map(accountLabel))).map(a => ({ a, v: sum(all.filter(t => accountLabel(t) === a).map(t => t.amount_cents)) }));
    const qs = new URLSearchParams({ kind: "deposits" });
    if (year) qs.set("year", year); if (from) qs.set("from", from); if (to) qs.set("to", to); if (account) qs.set("account", account); if (cls) qs.set("class", cls);
    const codeOf = (id: string | null) => txns.find(t => t.id === id);
    return (
      <div className="space-y-6">
        {form?.type === "deposit" ? <TxnForm type="deposit" txns={txns} presetWithdrawalId={form.preset} onDone={() => setForm(null)} onCancel={() => setForm(null)} />
          : <button className={`${btnPrimary} print:hidden`} onClick={() => setForm({ type: "deposit" })}>+ Record a deposit</button>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card label="Lifetime deposited back to banks" value={fmtCents(sum(all.map(t => t.amount_cents)))} tone="good" sub={`${all.length} deposits, all years`} />
          <Card label={`Deposited in ${thisYear}`} value={fmtCents(byYear.find(r => r.y === thisYear)?.v || 0)} />
          <Card label="Personal deposits" value={fmtCents(sum(all.filter(t => t.account_class === "personal").map(t => t.amount_cents)))} />
          <Card label="Business deposits" value={fmtCents(sum(all.filter(t => t.account_class === "business").map(t => t.amount_cents)))} />
          <Card label="Linked to a withdrawal" value={fmtCents(sum(matched.map(t => t.amount_cents)))} sub={`${matched.length} deposits`} />
          <Card label="Not yet matched" value={fmtCents(sum(unmatched.map(t => t.amount_cents)))} sub={`${unmatched.length} deposits`} tone={unmatched.length ? "warn" : "plain"} />
          <Card label="Still outstanding" value={fmtCents(sum(open.map(s => s.remaining)))} sub="Not yet deposited back" tone={open.length ? "warn" : "good"} />
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <div><h3 className="font-display text-lg text-[#1E3A5F] mb-2">Deposits by year</h3>
            <TableWrap min="min-w-0"><tbody>{byYear.map(r => <tr key={r.y} className="border-t first:border-t-0 border-[#1E3A5F]/10"><Td>{r.y}</Td><Td right>{fmtCents(r.v)}</Td></tr>)}</tbody></TableWrap></div>
          <div><h3 className="font-display text-lg text-[#1E3A5F] mb-2">Deposits by bank account</h3>
            <TableWrap min="min-w-0"><tbody>{byAcct.length === 0 && <tr><Td>No deposits yet.</Td></tr>}{byAcct.map(r => <tr key={r.a} className="border-t first:border-t-0 border-[#1E3A5F]/10"><Td>{r.a}</Td><Td right>{fmtCents(r.v)}</Td></tr>)}</tbody></TableWrap></div>
        </div>
        <section>
          <h3 className="font-display text-lg text-[#1E3A5F] mb-2">Deposit history</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-2 print:hidden">
            <div><label className={labelCls}>Year</label><select className={inputCls} value={year} onChange={e => setYear(e.target.value)}><option value="">All</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></div>
            <div><label className={labelCls}>From</label><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></div>
            <div><label className={labelCls}>To</label><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></div>
            <div><label className={labelCls}>Account</label><select className={inputCls} value={account} onChange={e => setAccount(e.target.value)}><option value="">All</option>{accountsList.map(a => <option key={a} value={a}>{a}</option>)}</select></div>
            <div><label className={labelCls}>Personal / business</label><select className={inputCls} value={cls} onChange={e => setCls(e.target.value as any)}><option value="">Both</option><option value="personal">Personal</option><option value="business">Business</option></select></div>
          </div>
          <div className="flex flex-wrap gap-2 mb-3 print:hidden">
            <button className={btnGhost} onClick={() => window.print()}>Print</button>
            <a className={btnGhost} href={`/api/cash/export?${qs}&format=pdf`} target="_blank" rel="noreferrer">Download PDF</a>
            <a className={btnGhost} href={`/api/cash/export?${qs}&format=csv`}>Export CSV</a>
          </div>
          <TableWrap min="min-w-[900px]"><THead><Th>Date</Th><Th right>Amount</Th><Th>Destination account</Th><Th>Class</Th><Th>Original withdrawal</Th><Th>Withdrawn on</Th><Th>Receipt</Th><Th>Notes</Th></THead><tbody>
            {filtered.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-[#1E3A5F]/50">No deposits match.</td></tr>}
            {filtered.map(t => { const w = codeOf(t.original_txn_id); return (
              <tr key={t.id} className="border-t border-[#1E3A5F]/10">
                <Td className="whitespace-nowrap"><IdLink t={t} /><div className="text-xs text-[#1E3A5F]/60">{fmtDate(t.txn_date)}</div></Td><Td right>{fmtCents(t.amount_cents)}</Td><Td>{accountLabel(t)}</Td><Td><ClassBadge cls={t.account_class} /></Td>
                <Td>{w ? <IdLink t={w} /> : <span className="text-ember font-semibold">Not matched</span>}</Td><Td className="whitespace-nowrap">{w ? fmtDate(w.txn_date) : ""}</Td><Td>{clip(attachCounts[t.id])}</Td><Td>{t.notes}</Td>
              </tr>); })}
            {filtered.length > 0 && <tr className="border-t-2 border-[#1E3A5F]/30 font-bold"><Td>Total</Td><Td right>{fmtCents(sum(filtered.map(t => t.amount_cents)))}</Td><td colSpan={6} /></tr>}
          </tbody></TableWrap>
        </section>
      </div>
    );
  }

  // ------------------------------------------------------------ Outstanding
function Outstanding({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const total = sum(open.map(s => s.remaining));
    const pc = (c: AccountClass) => sum(open.filter(s => s.withdrawal.account_class === c).map(s => s.remaining));
    const prev = open.filter(s => +s.withdrawal.txn_date.slice(0, 4) < thisYear);
    return (
      <div className="space-y-6">
        {form?.type === "deposit" && <TxnForm type="deposit" txns={txns} presetWithdrawalId={form.preset} onDone={() => setForm(null)} onCancel={() => setForm(null)} />}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card label="Total outstanding" value={fmtCents(total)} tone={total ? "warn" : "good"} />
          <Card label="Personal" value={fmtCents(pc("personal"))} />
          <Card label="Business" value={fmtCents(pc("business"))} />
          <Card label="From previous years" value={fmtCents(sum(prev.map(s => s.remaining)))} sub={`${prev.length} withdrawal${prev.length === 1 ? "" : "s"} carried forward`} />
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button className={btnGhost} onClick={() => window.print()}>Print</button>
          <a className={btnGhost} href="/api/cash/export?kind=outstanding&format=pdf" target="_blank" rel="noreferrer">Download PDF</a>
          <a className={btnGhost} href="/api/cash/export?kind=outstanding&format=csv">Export CSV</a>
        </div>
        <TableWrap min="min-w-[960px]"><THead><Th>ID</Th><Th>Original date</Th><Th right>Original amount</Th><Th right>Deposited</Th><Th right>Remaining</Th><Th right>Days out</Th><Th>Account</Th><Th>Class</Th><Th>Held at</Th><Th>Purpose</Th><Th /></THead><tbody>
          {open.length === 0 && <tr><td colSpan={11} className="px-3 py-6 text-center text-[#1E3A5F]/50">Nothing outstanding.</td></tr>}
          {open.map(s => (
            <tr key={s.withdrawal.id} className="border-t border-[#1E3A5F]/10">
              <Td><IdLink t={s.withdrawal} /></Td><Td className="whitespace-nowrap">{fmtDate(s.withdrawal.txn_date)}{+s.withdrawal.txn_date.slice(0, 4) < thisYear && <div className="text-[11px] text-amber-700">carried from {s.withdrawal.txn_date.slice(0, 4)}</div>}</Td>
              <Td right>{fmtCents(s.withdrawal.amount_cents)}</Td><Td right>{fmtCents(s.applied)}</Td><Td right className="font-bold">{fmtCents(s.remaining)}</Td><Td right>{s.ageDays}</Td>
              <Td>{accountLabel(s.withdrawal)}</Td><Td><ClassBadge cls={s.withdrawal.account_class} /></Td><Td>{s.withdrawal.cash_location}</Td><Td>{s.withdrawal.purpose}</Td>
              <Td right><div className="flex gap-3 justify-end whitespace-nowrap print:hidden"><button className="underline font-semibold text-[#1E3A5F]" onClick={() => setForm({ type: "deposit", preset: s.withdrawal.id })}>Add deposit</button><Link href={`/admin/cash/${s.withdrawal.id}`} className="underline text-[#1E3A5F]">History</Link></div></Td>
            </tr>))}
        </tbody></TableWrap>
      </div>
    );
  }

  // ---------------------------------------------------------------- Reports
function Reports({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const [year, setYear] = useState(thisYear); const [mode, setMode] = useState<ReportMode>("ytd");
    const r = reportRange(year, mode, today);
    const s = periodSummary(txns, r.from, r.to);
    const nowOpen = sum(open.map(x => x.remaining));
    const qs = `kind=report&year=${year}&mode=${mode}`;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <div><label className={labelCls}>Year</label><select className={inputCls} value={year} onChange={e => setYear(+e.target.value)}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></div>
          <div><label className={labelCls}>Report</label><select className={inputCls} value={mode} onChange={e => setMode(e.target.value as ReportMode)}><option value="ytd">Year to date</option><option value="full">Full year</option><option value="lifetime">Lifetime (all years)</option></select></div>
          <button className={btnGhost} onClick={() => window.print()}>Print report</button>
          <a className={btnGhost} href={`/api/cash/export?${qs}&format=pdf`} target="_blank" rel="noreferrer">Download PDF</a>
          <a className={btnGhost} href={`/api/cash/export?${qs}&format=csv`}>Export CSV</a>
          <a className={btnGhost} href={`/api/cash/export?kind=history&year=${year}&format=pdf`} target="_blank" rel="noreferrer">All {year} transactions (PDF)</a>
          <a className={btnGhost} href={`/api/cash/export?kind=history&format=csv`}>Everything ever (CSV)</a>
        </div>
        <div>
          <h2 className="font-display text-2xl text-[#1E3A5F]">Cash Report: {r.label}</h2>
          <p className="text-xs text-[#1E3A5F]/50">Sunrise Wood Creations LLC. This documents where cash came from, where it went and when it returned. It does not decide tax treatment.</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {r.from && <Card label="Carried in (outstanding at start)" value={fmtCents(s.openingOutstanding)} sub={`${s.openingItems.length} earlier withdrawal${s.openingItems.length === 1 ? "" : "s"}`} />}
          <Card label="Withdrawals this period" value={fmtCents(s.withdrawals)} sub={`${s.withdrawalCount} withdrawals`} />
          <Card label="Deposits this period" value={fmtCents(s.deposits)} sub={`${s.depositCount} deposits`} tone="good" />
          {r.from && <Card label="Deposits against earlier-year withdrawals" value={fmtCents(s.depositsAgainstEarlierWithdrawals)} />}
          <Card label="Outstanding at end of period" value={fmtCents(s.closingOutstanding)} tone={s.closingOutstanding ? "warn" : "good"} />
          <Card label="Cash on hand right now" value={fmtCents(nowOpen)} sub="All years" />
          <Card label="Deposits not yet matched" value={fmtCents(s.unmatchedDeposits)} />
          <Card label="Adjustments" value={fmtCents(s.adjustments)} />
        </div>
        <section><h3 className="font-display text-lg text-[#1E3A5F] mb-2">Personal vs business</h3>
          <TableWrap min="min-w-[520px]"><THead><Th /><Th right>Withdrawals</Th><Th right>Deposits</Th><Th right>Carried in</Th><Th right>Outstanding at end</Th></THead><tbody>
            {(["personal", "business"] as const).map(c => <tr key={c} className="border-t border-[#1E3A5F]/10"><Td className="font-semibold capitalize">{c}</Td><Td right>{fmtCents(s.byClass[c].withdrawals)}</Td><Td right>{fmtCents(s.byClass[c].deposits)}</Td><Td right>{fmtCents(s.byClass[c].opening)}</Td><Td right>{fmtCents(s.byClass[c].closing)}</Td></tr>)}
          </tbody></TableWrap></section>
        <section><h3 className="font-display text-lg text-[#1E3A5F] mb-2">By bank account</h3>
          <TableWrap min="min-w-[560px]"><THead><Th>Account</Th><Th>Class</Th><Th right>Withdrawals</Th><Th right>Deposits</Th><Th right>Outstanding at end</Th></THead><tbody>
            {s.byAccount.length === 0 && <tr><td colSpan={5} className="px-3 py-5 text-center text-[#1E3A5F]/50">No activity in this period.</td></tr>}
            {s.byAccount.map(a => <tr key={a.key} className="border-t border-[#1E3A5F]/10"><Td>{a.label}</Td><Td><ClassBadge cls={a.cls} /></Td><Td right>{fmtCents(a.withdrawals)}</Td><Td right>{fmtCents(a.deposits)}</Td><Td right>{fmtCents(a.outstanding)}</Td></tr>)}
          </tbody></TableWrap></section>
        {s.openingItems.length > 0 && <section><h3 className="font-display text-lg text-[#1E3A5F] mb-2">Withdrawals carried forward from earlier years</h3>
          <TableWrap min="min-w-[600px]"><THead><Th>ID</Th><Th>Original date</Th><Th right>Original amount</Th><Th right>Outstanding at start</Th><Th>Account</Th><Th>Purpose</Th></THead><tbody>
            {s.openingItems.map(i => <tr key={i.withdrawal.id} className="border-t border-[#1E3A5F]/10"><Td><IdLink t={i.withdrawal} /></Td><Td>{fmtDate(i.withdrawal.txn_date)}</Td><Td right>{fmtCents(i.withdrawal.amount_cents)}</Td><Td right>{fmtCents(i.remaining)}</Td><Td>{accountLabel(i.withdrawal)}</Td><Td>{i.withdrawal.purpose}</Td></tr>)}
          </tbody></TableWrap></section>}
        {[["Withdrawals in this period", s.withdrawalList], ["Deposits in this period", s.depositList], ["Adjustments and cash transfers", s.otherList]].map(([title, list]) => (list as CashTxn[]).length > 0 && (
          <section key={title as string}><h3 className="font-display text-lg text-[#1E3A5F] mb-2">{title as string}</h3>
            <TableWrap min="min-w-[760px]"><THead><Th>ID</Th><Th>Date</Th><Th>Type</Th><Th>Account</Th><Th right>Amount</Th><Th>Accounting classification</Th><Th>Purpose</Th></THead><tbody>
              {(list as CashTxn[]).map(t => <tr key={t.id} className="border-t border-[#1E3A5F]/10"><Td><IdLink t={t} /></Td><Td>{fmtDate(t.txn_date)}</Td><Td>{TYPE_LABEL[t.txn_type]}</Td><Td>{accountLabel(t)} <ClassBadge cls={t.account_class} /></Td><Td right>{fmtCents(t.amount_cents)}</Td><Td>{accountingLabel(t.accounting_class)}</Td><Td>{t.purpose}</Td></tr>)}
            </tbody></TableWrap></section>)
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- History
function History({ c }: { c: Ctx }) {
  const { txns, attachCounts, today, thisYear, active, open, years, accountsList, form, setForm, go, clip } = c;
    const [q, setQ] = useState(""); const [type, setType] = useState(""); const [year, setYear] = useState(""); const [voided, setVoided] = useState(false);
    const rows = txns.filter(t => (voided || isActive(t)) && (!type || t.txn_type === type) && (!year || t.txn_date.startsWith(year)))
      .filter(t => !q || `${t.txn_code} ${t.purpose} ${accountLabel(t)} ${t.notes} ${t.reference} ${t.amount_cents / 100}`.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => (b.txn_date + b.created_at).localeCompare(a.txn_date + a.created_at));
    return (
      <div>
        <div className="flex flex-wrap gap-2 mb-3 print:hidden">
          <button className={btnPrimary} onClick={() => setForm(form?.type === "transfer" ? null : { type: "transfer" })}>+ Cash transfer</button>
          <button className={btnPrimary} onClick={() => setForm(form?.type === "adjustment" ? null : { type: "adjustment" })}>+ Adjustment</button>
          <a className={btnGhost} href={`/api/cash/export?kind=history${year ? `&year=${year}` : ""}&format=pdf`} target="_blank" rel="noreferrer">Download PDF</a>
          <a className={btnGhost} href={`/api/cash/export?kind=history${year ? `&year=${year}` : ""}&format=csv`}>Export CSV</a>
          <button className={btnGhost} onClick={() => window.print()}>Print</button>
        </div>
        {(form?.type === "transfer" || form?.type === "adjustment") && <TxnForm type={form.type} txns={txns} onDone={() => setForm(null)} onCancel={() => setForm(null)} />}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 print:hidden">
          <input aria-label="Search" placeholder="Search…" className={`${inputCls} col-span-2 sm:col-span-1`} value={q} onChange={e => setQ(e.target.value)} />
          <select aria-label="Type" className={inputCls} value={type} onChange={e => setType(e.target.value)}><option value="">All types</option>{(Object.keys(TYPE_LABEL) as TxnType[]).map(k => <option key={k} value={k}>{TYPE_LABEL[k]}</option>)}</select>
          <select aria-label="Year" className={inputCls} value={year} onChange={e => setYear(e.target.value)}><option value="">All years</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
          <label className="flex items-center gap-2 text-sm text-[#1E3A5F]"><input type="checkbox" className="w-auto" checked={voided} onChange={e => setVoided(e.target.checked)} />Show voided</label>
        </div>
        <TableWrap min="min-w-[900px]"><THead><Th>ID</Th><Th>Date</Th><Th>Type</Th><Th>Account</Th><Th>Class</Th><Th right>Amount</Th><Th>Accounting</Th><Th>Purpose</Th><Th>Files</Th><Th>Status</Th></THead><tbody>
          {rows.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-[#1E3A5F]/50">No transactions match.</td></tr>}
          {rows.map(t => { const st = t.txn_type === "withdrawal" && !t.voided_at ? withdrawalState(t, txns).status : null; return (
            <tr key={t.id} className={`border-t border-[#1E3A5F]/10 ${t.voided_at ? "opacity-50" : ""}`}>
              <Td><IdLink t={t} /></Td><Td className="whitespace-nowrap">{fmtDate(t.txn_date)}</Td><Td>{TYPE_LABEL[t.txn_type]}</Td><Td>{accountLabel(t)}</Td><Td><ClassBadge cls={t.account_class} /></Td>
              <Td right>{fmtCents(t.amount_cents)}</Td><Td>{accountingLabel(t.accounting_class)}</Td><Td>{t.purpose}</Td><Td>{clip(attachCounts[t.id])}</Td>
              <Td>{t.voided_at ? <StatusBadge s="voided" /> : st ? <StatusBadge s={st} /> : ""}</Td>
            </tr>); })}
        </tbody></TableWrap>
      </div>
    );
  }

