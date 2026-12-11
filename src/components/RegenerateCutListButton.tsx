"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AdminButton from "@/components/AdminButton";

export default function RegenerateCutListButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(false);

  async function go() {
    setLoading(true); setMsg("");
    const res = await fetch(`/api/orders/${orderId}/cutlist-home`, { method: "POST" });
    const b = await res.json().catch(() => ({}));
    setLoading(false); setConfirming(false);
    if (res.ok) { setOk(true); setMsg("Done. The cut list is on your Home Screen. Press Add to stock there for each piece and this order's pickets and cost will fill in."); router.refresh(); }
    else setMsg(b.error || "Couldn't do that.");
  }

  return (
    <div className="mb-4">
      {confirming ? (
        <div className="border border-[#1E3A5F]/15 rounded-lg bg-white px-4 py-3 text-sm text-[#1E3A5F]">
          <p className="mb-2">This makes a new cut list for this order and puts it on the Home Screen. Any older cut list for this order comes off the Home Screen, and pieces already counted for it give their pickets back to the pallet. The order's pickets and cost start over. No customer email is sent and the order's status doesn't change.</p>
          <div className="flex gap-2">
            <AdminButton size="sm" onClick={go} disabled={loading}>{loading ? "Working..." : "Yes, regenerate"}</AdminButton>
            <AdminButton size="sm" variant="secondary" onClick={() => setConfirming(false)}>Cancel</AdminButton>
          </div>
        </div>
      ) : (
        <AdminButton size="sm" variant="secondary" onClick={() => setConfirming(true)}>Regenerate cut list &amp; add to Home Screen</AdminButton>
      )}
      {msg && <p className={`text-xs mt-2 ${ok ? "text-sage" : "text-ember"}`}>{msg}</p>}
    </div>
  );
}
