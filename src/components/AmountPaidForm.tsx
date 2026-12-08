"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import PaymentEntry from "@/components/PaymentEntry";

const LABELS: Record<string, string> = { cash: "Cash", card: "Credit / debit card", check: "Check", venmo: "Venmo", zelle: "Zelle" };

export interface PaymentRow { id: string; amount_cents: number; method: string | null; reference: string | null; paid_at: string }

export default function AmountPaidForm({
  orderId, priceCents, initialAmountPaidCents, payments
}: {
  orderId: string;
  priceCents: number;
  initialAmountPaidCents: number;
  payments: PaymentRow[];
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editMethod, setEditMethod] = useState("");
  const [editRef, setEditRef] = useState("");
  const [savingDate, setSavingDate] = useState(false);

  function startEdit(p: PaymentRow) {
    // Show the Eastern calendar day this payment is currently recorded on.
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(p.paid_at));
    setEditDate(parts);
    setEditMethod(p.method || "");
    setEditRef(p.reference || "");
    setEditingId(p.id);
  }

  async function saveDate(id: string) {
    setSavingDate(true);
    setError("");
    const res = await fetch(`/api/orders/${orderId}/payments`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId: id, paidDate: editDate, method: editMethod, reference: editRef })
    });
    setSavingDate(false);
    if (res.ok) { setEditingId(null); router.refresh(); }
    else setError((await res.json().catch(() => ({}))).error || "Couldn't save that change.");
  }

  const total = priceCents / 100;
  const paid = initialAmountPaidCents / 100;
  const due = total - paid;

  async function remove(id: string) {
    if (!window.confirm("Remove this payment?")) return;
    setError("");
    const res = await fetch(`/api/orders/${orderId}/payments?paymentId=${id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else setError((await res.json().catch(() => ({}))).error || "Couldn't remove that.");
  }

  return (
    <div className="bg-cream border border-[#1E3A5F]/10 rounded-lg p-4 mt-4">
      <div className="grid grid-cols-3 gap-4 mb-3 text-sm">
        <div>
          <div className="text-[#1E3A5F]/50 text-xs mb-1">Total</div>
          <div className="font-semibold text-[#1E3A5F]">${total.toFixed(2)}</div>
        </div>
        <div>
          <div className="text-[#1E3A5F]/50 text-xs mb-1">Amount paid</div>
          <div className="font-semibold text-[#1E3A5F]">${paid.toFixed(2)}</div>
        </div>
        <div>
          <div className="text-[#1E3A5F]/50 text-xs mb-1">Still owed</div>
          <div className={`font-semibold ${due > 0 ? "text-ember" : "text-sage"}`}>${due.toFixed(2)}</div>
        </div>
      </div>

      {payments.length > 0 ? (
        <ul className="mb-3 divide-y divide-[#1E3A5F]/10 border border-[#1E3A5F]/10 rounded-md bg-white text-sm">
          {payments.map(p => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <span className="font-semibold text-[#1E3A5F]">${(p.amount_cents / 100).toFixed(2)}</span>
                <span className="text-[#1E3A5F]/70"> · {LABELS[p.method || ""] || "Method not recorded"}</span>
                {p.reference && <span className="text-[#1E3A5F]/50 text-xs"> · #{p.reference}</span>}
                {editingId === p.id ? (
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)} className="border border-[#1E3A5F]/15 rounded-md px-2 py-1 text-sm" />
                    <select value={editMethod} onChange={e => setEditMethod(e.target.value)} className="border border-[#1E3A5F]/15 rounded-md px-2 py-1 text-sm bg-white">
                      <option value="">How they paid</option>
                      {Object.entries(LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                    {(editMethod === "venmo" || editMethod === "zelle" || editMethod === "check" || editMethod === "card") && (
                      <input value={editRef} onChange={e => setEditRef(e.target.value)} placeholder={editMethod === "venmo" ? "Venmo transaction #" : editMethod === "zelle" ? "Zelle transaction #" : "Reference (optional)"} className="border border-[#1E3A5F]/15 rounded-md px-2 py-1 text-sm w-44" />
                    )}
                    <button type="button" onClick={() => saveDate(p.id)} disabled={savingDate || !editDate || !editMethod} className="bg-[#1E3A5F] text-white px-3 py-1 rounded-md text-xs font-semibold disabled:opacity-60">{savingDate ? "Saving..." : "Save"}</button>
                    <button type="button" onClick={() => setEditingId(null)} className="text-xs text-[#1E3A5F]/60 underline">Cancel</button>
                  </div>
                ) : (
                  <div className="text-[#1E3A5F]/40 text-xs">
                    {new Date(p.paid_at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" })}
                    <button type="button" onClick={() => startEdit(p)} className="ml-2 underline text-[#1E3A5F]/70">Edit</button>
                  </div>
                )}
              </div>
              <button type="button" onClick={() => remove(p.id)} className="text-xs text-ember shrink-0">Remove</button>
            </li>
          ))}
        </ul>
      ) : paid > 0 ? (
        <p className="text-xs text-[#1E3A5F]/50 mb-3">${paid.toFixed(2)} paid (no payment details recorded).</p>
      ) : null}

      {error && <p className="text-ember text-xs mb-2">{error}</p>}

      {adding ? (
        <PaymentEntry
          orderId={orderId}
          defaultAmount={due > 0 ? due.toFixed(2) : ""}
          buttonLabel="Save payment"
          onSaved={() => { setAdding(false); router.refresh(); }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="bg-[#1E3A5F] text-white px-4 py-1.5 rounded-md text-xs font-semibold">
          + Add payment
        </button>
      )}
    </div>
  );
}
