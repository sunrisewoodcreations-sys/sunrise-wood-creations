"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AdminButton from "@/components/AdminButton";

export type OldOrderOption = { id: string; label: string };

// Cut list page: pick an existing order (including old, finished ones), regenerate its
// cut list and put it on the Home Screen so its pickets and cost can be redone.
export default function RegenerateOrderCutList({ orders }: { orders: OldOrderOption[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [orderId, setOrderId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(false);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? orders.filter(o => o.label.toLowerCase().includes(t)) : orders).slice(0, 60);
  }, [q, orders]);

  async function go() {
    setLoading(true); setMsg("");
    const res = await fetch(`/api/orders/${orderId}/cutlist-home`, { method: "POST" });
    const b = await res.json().catch(() => ({}));
    setLoading(false); setConfirming(false);
    if (res.ok) { setOk(true); setMsg("Done. It's on your Home Screen. Press Add to stock there for each piece and this order's pickets and cost fill in."); router.refresh(); }
    else { setOk(false); setMsg(b.error || "Couldn't do that."); }
  }

  return (
    <div className="mb-6 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Redo the cut list for an older order</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-3">
        Pick any planter order, even a finished one. It makes a new cut list and puts it on the Home Screen. Pieces added from there only update that order's pickets and cost (no stock change, no status change, no customer email).
      </p>
      <input value={q} onChange={e => { setQ(e.target.value); setOrderId(""); }} placeholder="Search by customer, order number or item" className="w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-base mb-2" />
      <select value={orderId} onChange={e => { setOrderId(e.target.value); setConfirming(false); }} className="w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-base mb-3">
        <option value="">Choose an order…</option>
        {shown.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      {confirming ? (
        <div className="border border-[#1E3A5F]/15 rounded-lg px-4 py-3 text-sm text-[#1E3A5F]">
          <p className="mb-2">Any older cut list for this order comes off the Home Screen, and pieces already counted for it give their pickets back to the pallet. The order's pickets and cost start over.</p>
          <div className="flex gap-2">
            <AdminButton size="sm" onClick={go} disabled={loading}>{loading ? "Working..." : "Yes, regenerate"}</AdminButton>
            <AdminButton size="sm" variant="secondary" onClick={() => setConfirming(false)}>Cancel</AdminButton>
          </div>
        </div>
      ) : (
        <AdminButton size="sm" onClick={() => setConfirming(true)} disabled={!orderId}>Regenerate cut list &amp; add to Home Screen</AdminButton>
      )}
      {msg && <p className={`text-sm mt-3 ${ok ? "text-sage" : "text-ember"}`}>{msg}</p>}
    </div>
  );
}
