"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const dollars = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));
const inputCls = "w-full border border-[#1E3A5F]/15 rounded-md pl-6 pr-2 py-2 text-sm bg-white";

// Admin only: what the outsourced top, frame and bags cost for this set, so
// profit isn't counted as 100% of the sale.
export default function CornholeCostsForm({ orderId, itemId, itemTitle, initialTop, initialFrame, initialBags, initialDesign }: {
  orderId: string; itemId?: string; itemTitle: string; initialTop: number | null; initialFrame: number | null; initialBags: number | null; initialDesign: number | null;
}) {
  const router = useRouter();
  const [top, setTop] = useState(dollars(initialTop));
  const [frame, setFrame] = useState(dollars(initialFrame));
  const [bags, setBags] = useState(dollars(initialBags));
  const [design, setDesign] = useState(dollars(initialDesign));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const total = [top, frame, bags, design].reduce((s, v) => s + (parseFloat(v) || 0), 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setMsg("");
    const res = await fetch(`/api/orders/${orderId}/cornhole-costs`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId, top, frame, bags, design })
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setMsg(data.error || "Couldn't save."); return; }
    setMsg("Saved.");
    router.refresh();
  }

  const field = (label: string, value: string, set: (v: string) => void) => (
    <div>
      <label className="block text-xs text-[#1E3A5F]/60 mb-1">{label}</label>
      <div className="relative">
        <span className="absolute left-2 top-2 text-sm text-[#1E3A5F]/50">$</span>
        <input inputMode="decimal" className={inputCls} value={value} onChange={e => set(e.target.value)} placeholder="0.00" />
      </div>
    </div>
  );

  return (
    <form onSubmit={save} className="bg-cream/50 border border-[#1E3A5F]/10 rounded-lg px-4 py-3 mb-2">
      <div className="text-xs font-semibold text-[#1E3A5F] mb-2">{itemTitle}: what your parts cost (only you see this)</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {field("Top", top, setTop)}
        {field("Frame", frame, setFrame)}
        {field("Bags", bags, setBags)}
        {field("Design fee", design, setDesign)}
      </div>
      <div className="flex items-center gap-3 mt-2">
        <button type="submit" disabled={saving} className="bg-[#1E3A5F] text-white px-4 py-2 rounded-md text-sm font-semibold disabled:opacity-60">{saving ? "Saving..." : "Save costs"}</button>
        <span className="text-sm text-[#1E3A5F]/70">Total cost: <strong>${total.toFixed(2)}</strong></span>
        {msg && <span className="text-xs text-[#1E3A5F]/60">{msg}</span>}
      </div>
    </form>
  );
}
