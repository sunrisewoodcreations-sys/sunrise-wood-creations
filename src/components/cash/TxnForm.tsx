"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ACCOUNTING_CLASSES, AccountClass, CashTxn, TxnType, accountLabel, fmtCents, fmtDate, outstandingList, todayEastern } from "@/lib/cash";
import { btnGhost, btnPrimary, inputCls, labelCls } from "./ui";

const TITLES: Record<TxnType, string> = {
  withdrawal: "Record a cash withdrawal",
  deposit: "Record a cash deposit",
  transfer: "Record a cash transfer",
  adjustment: "Record an adjustment"
};

export default function TxnForm({ type, txns, presetWithdrawalId, onDone, onCancel }: {
  type: TxnType; txns: CashTxn[]; presetWithdrawalId?: string; onDone?: () => void; onCancel?: () => void;
}) {
  const router = useRouter();
  const open = useMemo(() => outstandingList(txns), [txns]);
  const preset = open.find(s => s.withdrawal.id === presetWithdrawalId);

  const [linkId, setLinkId] = useState(preset?.withdrawal.id || "");
  const linked = open.find(s => s.withdrawal.id === linkId);
  const [date, setDate] = useState(todayEastern());
  const [amount, setAmount] = useState(preset ? (preset.remaining / 100).toFixed(2) : "");
  const [bank, setBank] = useState(preset?.withdrawal.bank_name || "Huntington");
  const [account, setAccount] = useState(preset?.withdrawal.account_name || "");
  const [cls, setCls] = useState<AccountClass>(preset?.withdrawal.account_class || "personal");
  const [destAccount, setDestAccount] = useState("");
  const [destCls, setDestCls] = useState<AccountClass>("business");
  const [purpose, setPurpose] = useState("");
  const [location, setLocation] = useState(type === "withdrawal" ? "Home" : "");
  const [acctClass, setAcctClass] = useState("unclassified");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dupe, setDupe] = useState(false);
  const [saved, setSaved] = useState<{ id: string; code: string } | null>(null);

  const banks = useMemo(() => Array.from(new Set(txns.map(t => t.bank_name).filter(Boolean))) as string[], [txns]);
  const accounts = useMemo(() => Array.from(new Set(txns.map(t => t.account_name).filter(Boolean))) as string[], [txns]);

  function pickWithdrawal(id: string) {
    setLinkId(id);
    const s = open.find(x => x.withdrawal.id === id);
    if (s) {
      setBank(s.withdrawal.bank_name || bank); setAccount(s.withdrawal.account_name || account); setCls(s.withdrawal.account_class);
      setAmount((s.remaining / 100).toFixed(2));
    }
  }

  async function submit(allowDuplicate = false) {
    setError(""); setDupe(false);
    if ((type === "adjustment") && !linkId) { setError("Choose the withdrawal this adjustment applies to."); return; }
    setBusy(true);
    const res = await fetch("/api/cash", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        txn_type: type, txn_date: date, amount, bank_name: bank, account_name: account, account_class: cls,
        destination_account: destAccount, destination_class: type === "transfer" ? destCls : null,
        purpose, cash_location: location, accounting_class: acctClass, reference, notes,
        original_txn_id: linkId || null, allowDuplicate
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setBusy(false); setError(data.error || "Could not save."); setDupe(!!data.duplicate); return; }
    const id = data.transaction.id as string;
    if (files.length) {
      const fd = new FormData();
      files.forEach(f => fd.append("file", f));
      const up = await fetch(`/api/cash/${id}/attachments`, { method: "POST", body: fd });
      if (!up.ok) {
        const u = await up.json().catch(() => ({}));
        setError(`Saved as ${data.transaction.txn_code}, but the attachment failed: ${u.error || "unknown error"}. Open the record to attach it again.`);
      }
    }
    setBusy(false);
    setSaved({ id, code: data.transaction.txn_code });
    router.refresh();
  }

  if (saved) {
    return (
      <div className="bg-white border border-green-200 rounded-xl p-5 mb-6">
        <p className="font-semibold text-sage mb-1" role="status">Saved as {saved.code}.</p>
        {error && <p className="text-sm text-ember mb-2" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2 mt-2">
          <Link href={`/admin/cash/${saved.id}`} className={btnPrimary}>Open / print this record</Link>
          <button type="button" className={btnGhost} onClick={() => onDone?.()}>Done</button>
        </div>
      </div>
    );
  }

  const remainingNote = linked ? `Outstanding: ${fmtCents(linked.remaining)} of ${fmtCents(linked.withdrawal.amount_cents)} (withdrawn ${fmtDate(linked.withdrawal.txn_date)})` : "";

  return (
    <form onSubmit={e => { e.preventDefault(); submit(false); }} className="bg-white border border-[#1E3A5F]/15 rounded-xl p-4 sm:p-5 mb-6 space-y-4">
      <h3 className="font-display text-lg text-[#1E3A5F]">{TITLES[type]}</h3>

      {(type === "deposit" || type === "adjustment" || type === "transfer") && (
        <div>
          <label className={labelCls} htmlFor="cash-link">{type === "deposit" ? "Which withdrawal is this money from?" : type === "adjustment" ? "Which withdrawal does this apply to? (required)" : "Related withdrawal (optional)"}</label>
          <select id="cash-link" className={inputCls} value={linkId} onChange={e => pickWithdrawal(e.target.value)}>
            <option value="">{type === "deposit" ? "Not linked to a withdrawal (match it later)" : "None"}</option>
            {open.map(s => (
              <option key={s.withdrawal.id} value={s.withdrawal.id}>
                {s.withdrawal.txn_code} · {fmtDate(s.withdrawal.txn_date)} · {accountLabel(s.withdrawal)} · {fmtCents(s.remaining)} left
              </option>
            ))}
          </select>
          {remainingNote && <p className="text-xs text-[#1E3A5F]/60 mt-1">{remainingNote}</p>}
          {type === "deposit" && !linkId && <p className="text-xs text-ember mt-1">A deposit that isn&rsquo;t linked won&rsquo;t reduce any outstanding cash. It will show under &ldquo;Not yet matched&rdquo;.</p>}
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className={labelCls} htmlFor="cash-date">Date</label><input id="cash-date" type="date" required className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="cash-amount">Amount ($)</label><input id="cash-amount" required inputMode="decimal" placeholder="500.00" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} /></div>
        <div>
          <label className={labelCls} htmlFor="cash-class">{type === "deposit" ? "Receiving account is" : "Account is"}</label>
          <select id="cash-class" className={inputCls} value={cls} onChange={e => setCls(e.target.value as AccountClass)}>
            <option value="personal">Personal</option><option value="business">Business</option>
          </select>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="cash-bank">{type === "deposit" ? "Bank receiving the money" : "Bank"}</label>
          <input id="cash-bank" list="cash-banks" className={inputCls} value={bank} onChange={e => setBank(e.target.value)} />
          <datalist id="cash-banks">{banks.map(b => <option key={b} value={b} />)}</datalist>
        </div>
        <div>
          <label className={labelCls} htmlFor="cash-acct">{type === "deposit" ? "Specific account receiving it" : "Specific account"}</label>
          <input id="cash-acct" list="cash-accts" placeholder="e.g. Personal checking ...1234" className={inputCls} value={account} onChange={e => setAccount(e.target.value)} />
          <datalist id="cash-accts">{accounts.map(b => <option key={b} value={b} />)}</datalist>
        </div>
      </div>

      {type === "transfer" && (
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={labelCls} htmlFor="cash-dest">Destination account or place</label><input id="cash-dest" className={inputCls} value={destAccount} onChange={e => setDestAccount(e.target.value)} placeholder="e.g. Business cash box" /></div>
          <div><label className={labelCls} htmlFor="cash-destcls">Destination is</label>
            <select id="cash-destcls" className={inputCls} value={destCls} onChange={e => setDestCls(e.target.value as AccountClass)}><option value="business">Business</option><option value="personal">Personal</option></select></div>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        <div><label className={labelCls} htmlFor="cash-purpose">{type === "deposit" ? "Purpose of the deposit" : type === "adjustment" ? "Reason for the adjustment" : "Reason / purpose"}</label>
          <input id="cash-purpose" className={inputCls} value={purpose} onChange={e => setPurpose(e.target.value)} placeholder={type === "withdrawal" ? "e.g. Personal emergency cash reserve" : ""} /></div>
        {type !== "deposit" && (
          <div><label className={labelCls} htmlFor="cash-loc">{type === "transfer" ? "New cash location" : "Where the cash is kept"}</label>
            <input id="cash-loc" className={inputCls} value={location} onChange={e => setLocation(e.target.value)} placeholder="Home, business, bank..." /></div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="cash-acctcls">Accounting classification</label>
          <select id="cash-acctcls" className={inputCls} value={acctClass} onChange={e => setAcctClass(e.target.value)}>
            {ACCOUNTING_CLASSES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <p className="text-xs text-[#1E3A5F]/50 mt-1">Never set automatically. You can change it any time.</p>
        </div>
        <div><label className={labelCls} htmlFor="cash-ref">Bank reference / confirmation # (optional)</label><input id="cash-ref" className={inputCls} value={reference} onChange={e => setReference(e.target.value)} /></div>
      </div>

      <div><label className={labelCls} htmlFor="cash-notes">Notes</label><textarea id="cash-notes" rows={2} className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} /></div>

      <div>
        <label className={labelCls} htmlFor="cash-files">Receipt or screenshot (JPG, PNG or PDF)</label>
        <input id="cash-files" type="file" multiple accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" onChange={e => setFiles(Array.from(e.target.files || []))} className="block w-full text-sm" />
        {files.length > 0 && <p className="text-xs text-[#1E3A5F]/60 mt-1">{files.length} file{files.length > 1 ? "s" : ""} will be attached when you save.</p>}
      </div>

      {error && (
        <div className="text-sm text-ember" role="alert">
          {error}
          {dupe && <button type="button" onClick={() => submit(true)} className="ml-2 underline font-semibold">Save it anyway</button>}
        </div>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Saving…" : "Save"}</button>
        {onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
