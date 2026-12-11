"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AdminButton from "@/components/AdminButton";

// Phone version of a pallet row: same edit / delete as the desktop table.
export default function PicketPurchaseCard({ purchase }: { purchase: any }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [purchasedAt, setPurchasedAt] = useState(purchase.purchased_at);
  const [quantity, setQuantity] = useState(String(purchase.quantity));
  const [totalCost, setTotalCost] = useState((purchase.total_cost_cents / 100).toString());
  const alreadyUsed = purchase.quantity - purchase.remaining_quantity;

  async function handleSave() {
    setLoading(true); setError("");
    const res = await fetch(`/api/pickets/purchases/${purchase.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ purchasedAt, quantity, totalCostCents: Math.round((Number(totalCost) || 0) * 100) })
    });
    setLoading(false);
    if (res.ok) { setEditing(false); router.refresh(); }
    else { const b = await res.json().catch(() => ({})); setError(b.error || "Couldn't save changes."); }
  }

  async function handleDelete() {
    setLoading(true); setError("");
    const res = await fetch(`/api/pickets/purchases/${purchase.id}`, { method: "DELETE" });
    setLoading(false);
    if (res.ok) router.refresh();
    else { const b = await res.json().catch(() => ({})); setError(b.error || "Couldn't delete this entry."); setConfirmingDelete(false); }
  }

  const input = "w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-base";

  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm font-semibold text-[#1E3A5F]">{new Date(purchase.purchased_at + "T00:00:00").toLocaleDateString()}</div>
        <span className={`text-sm font-bold px-2 py-1 rounded-full ${purchase.remaining_quantity > 0 ? "bg-sage/15 text-sage" : "bg-[#1E3A5F]/5 text-[#1E3A5F]/40"}`}>
          {purchase.remaining_quantity} left
        </span>
      </div>

      {editing ? (
        <div className="space-y-3">
          <label className="block text-xs text-[#1E3A5F]/60">Date purchased
            <input type="date" value={purchasedAt} onChange={e => setPurchasedAt(e.target.value)} className={input} />
          </label>
          <label className="block text-xs text-[#1E3A5F]/60">Pickets bought
            <input inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} className={input} />
          </label>
          <label className="block text-xs text-[#1E3A5F]/60">Total paid ($)
            <input inputMode="decimal" value={totalCost} onChange={e => setTotalCost(e.target.value)} className={input} />
          </label>
          <div className="flex gap-2">
            <AdminButton size="sm" onClick={handleSave} disabled={loading}>{loading ? "Saving..." : "Save"}</AdminButton>
            <AdminButton size="sm" variant="secondary" onClick={() => { setEditing(false); setError(""); }}>Cancel</AdminButton>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div>
              <div className="text-[10px] text-[#1E3A5F]/50 uppercase font-semibold">Bought</div>
              <div className="text-[#1E3A5F]/70">{purchase.quantity}</div>
            </div>
            <div>
              <div className="text-[10px] text-[#1E3A5F]/50 uppercase font-semibold">Total paid</div>
              <div className="text-[#1E3A5F]/70">${(purchase.total_cost_cents / 100).toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10px] text-[#1E3A5F]/50 uppercase font-semibold">Per picket</div>
              <div className="text-[#1E3A5F]/70">${(purchase.cost_per_picket_cents / 100).toFixed(2)}</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3">
            {confirmingDelete ? (
              <>
                <span className="text-xs text-[#1E3A5F]/60">{alreadyUsed > 0 ? "Delete pallet and undo its built pieces?" : "Delete this entry?"}</span>
                <AdminButton size="sm" variant="destructive" onClick={handleDelete} disabled={loading}>{loading ? "..." : "Confirm"}</AdminButton>
                <AdminButton size="sm" variant="secondary" onClick={() => setConfirmingDelete(false)}>Cancel</AdminButton>
              </>
            ) : (
              <>
                <AdminButton size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</AdminButton>
                <AdminButton size="sm" variant="destructive" onClick={() => setConfirmingDelete(true)}>Delete</AdminButton>
              </>
            )}
          </div>
        </>
      )}
      {error && <div className="text-ember text-xs mt-2">{error}</div>}
    </div>
  );
}
