"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ACCOUNTING_CLASSES, AccountClass, CashTxn, withdrawalState, fmtCents } from "@/lib/cash";
import TxnForm from "./TxnForm";
import { btnGhost, btnPrimary, inputCls, labelCls } from "./ui";

// Attach files, edit, add a deposit against this withdrawal, or void. Nothing here deletes anything.
export default function CashTxnActions({ txn, all }: { txn: CashTxn; all: CashTxn[] }) {
  const router = useRouter();
  const [panel, setPanel] = useState<"" | "edit" | "deposit" | "void">("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const st = txn.txn_type === "withdrawal" ? withdrawalState(txn, all) : null;

  const [f, setF] = useState({
    txn_date: txn.txn_date, amount: (txn.amount_cents / 100).toFixed(2), bank_name: txn.bank_name || "", account_name: txn.account_name || "",
    account_class: txn.account_class, purpose: txn.purpose || "", cash_location: txn.cash_location || "", accounting_class: txn.accounting_class,
    reference: txn.reference || "", notes: txn.notes || "", destination_account: txn.destination_account || ""
  });
  const [reason, setReason] = useState("");
  const set = (k: string, v: string) => setF(p => ({ ...p, [k]: v }));

  async function attach(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg("");
    const fd = new FormData(); Array.from(files).forEach(x => fd.append("file", x));
    const res = await fetch(`/api/cash/${txn.id}/attachments`, { method: "POST", body: fd });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setMsg(d.error || "Upload failed."); else { setMsg("Attached."); router.refresh(); }
  }
  async function save(allowDuplicate = false) {
    setBusy(true); setMsg("");
    const res = await fetch(`/api/cash/${txn.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, allowDuplicate }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(d.error || "Could not save."); return; }
    setMsg("Saved."); setPanel(""); router.refresh();
  }
  async function voidIt(restore = false) {
    setBusy(true); setMsg("");
    const res = await fetch(`/api/cash/${txn.id}/void`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason, restore }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(d.error || "Could not update."); return; }
    setPanel(""); router.refresh();
  }

  return (
    <section className="mb-6 border border-[#1E3A5F]/15 rounded-xl p-4 space-y-4">
      <h2 className="font-display text-lg text-[#1E3A5F]">Actions</h2>
      <div className="flex flex-wrap gap-2">
        <label className={`${btnGhost} cursor-pointer`}>
          {busy ? "Working…" : "Attach receipt / screenshot"}
          <input type="file" multiple className="sr-only" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" onChange={e => { attach(e.target.files); e.target.value = ""; }} />
        </label>
        {!txn.voided_at && <button className={btnGhost} onClick={() => setPanel(panel === "edit" ? "" : "edit")}>Edit details</button>}
        {!txn.voided_at && st && st.remaining > 0 && <button className={btnPrimary} onClick={() => setPanel(panel === "deposit" ? "" : "deposit")}>Add a deposit to this withdrawal</button>}
        {!txn.voided_at && <button className={btnGhost} onClick={() => setPanel(panel === "void" ? "" : "void")}>Void…</button>}
        {txn.voided_at && <button className={btnGhost} onClick={() => voidIt(true)}>Restore this record</button>}
      </div>
      {msg && <p role="status" className="text-sm text-[#1E3A5F]">{msg}</p>}

      {panel === "deposit" && st && <TxnForm type="deposit" txns={all} presetWithdrawalId={txn.id} onDone={() => { setPanel(""); router.refresh(); }} onCancel={() => setPanel("")} />}

      {panel === "edit" && (
        <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-3">
          <p className="text-xs text-[#1E3A5F]/60">Changes are saved to the change history with the old and new values.</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={f.txn_date} onChange={e => set("txn_date", e.target.value)} /></div>
            <div><label className={labelCls}>Amount ($)</label><input className={inputCls} value={f.amount} onChange={e => set("amount", e.target.value)} /></div>
            <div><label className={labelCls}>Personal or business</label><select className={inputCls} value={f.account_class} onChange={e => set("account_class", e.target.value as AccountClass)}><option value="personal">Personal</option><option value="business">Business</option></select></div>
            <div><label className={labelCls}>Bank</label><input className={inputCls} value={f.bank_name} onChange={e => set("bank_name", e.target.value)} /></div>
            <div><label className={labelCls}>Account</label><input className={inputCls} value={f.account_name} onChange={e => set("account_name", e.target.value)} /></div>
            <div><label className={labelCls}>Cash location</label><input className={inputCls} value={f.cash_location} onChange={e => set("cash_location", e.target.value)} /></div>
            <div><label className={labelCls}>Purpose</label><input className={inputCls} value={f.purpose} onChange={e => set("purpose", e.target.value)} /></div>
            <div><label className={labelCls}>Accounting classification</label><select className={inputCls} value={f.accounting_class} onChange={e => set("accounting_class", e.target.value)}>{ACCOUNTING_CLASSES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
            <div><label className={labelCls}>Bank reference</label><input className={inputCls} value={f.reference} onChange={e => set("reference", e.target.value)} /></div>
          </div>
          <div><label className={labelCls}>Notes</label><textarea rows={2} className={inputCls} value={f.notes} onChange={e => set("notes", e.target.value)} /></div>
          <div className="flex gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : "Save changes"}</button><button type="button" className={btnGhost} onClick={() => setPanel("")}>Cancel</button></div>
        </form>
      )}

      {panel === "void" && (
        <div className="space-y-2">
          <p className="text-sm text-[#1E3A5F]/70">Voiding keeps the record, its receipts and history, but removes it from every total. Use it for mistakes or duplicates. {txn.txn_type === "withdrawal" && st && st.linked.length > 0 ? `Deposits (${fmtCents(st.applied)}) are linked to this withdrawal, so void or unlink those first.` : ""}</p>
          <input className={inputCls} placeholder="Reason (required)" value={reason} onChange={e => setReason(e.target.value)} />
          <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !reason.trim()} onClick={() => voidIt(false)}>Void this record</button><button className={btnGhost} onClick={() => setPanel("")}>Cancel</button></div>
        </div>
      )}
    </section>
  );
}
