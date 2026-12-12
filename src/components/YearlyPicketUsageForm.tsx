"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function YearlyPicketUsageForm({ year, initialUsed, totalBought, onOrders, costOfUsedCents, short }: {
  year: number; initialUsed: number | null; totalBought: number; onOrders: number; costOfUsedCents: number | null; short: number;
}) {
  const router = useRouter();
  const [used, setUsed] = useState(initialUsed != null ? String(initialUsed) : "");
  const [left, setLeft] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const leftN = left.trim() === "" ? null : Math.round(Number(left));
  const suggested = leftN != null && isFinite(leftN) && leftN >= 0 ? Math.max(0, totalBought - leftN) : null;

  async function save(value: string | null) {
    setSaving(true); setMsg("");
    const res = await fetch("/api/pickets/yearly-usage", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year, picketsUsed: value })
    });
    setSaving(false);
    if (res.ok) { setMsg("Saved."); router.refresh(); } else setMsg((await res.json().catch(() => null))?.error || "Couldn't save.");
  }

  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5 mb-6">
      <div className="text-xs font-semibold text-[#1E3A5F]/50 uppercase tracking-wide mb-1">Pickets used in {year} (whole year)</div>
      <p className="text-sm text-[#1E3A5F]/60 mb-3">
        Enter the total you used this year, even if not every order shows it. Saving it takes those pickets out of your pallet inventory, oldest pallet first, and the reports count their cost.
      </p>

      <div className="text-sm text-[#1E3A5F] mb-3">
        Pallets logged: <strong>{totalBought}</strong> pickets bought · Already counted on orders: <strong>{onOrders}</strong>
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-3">
        <label className="text-xs text-[#1E3A5F]/70">
          Pickets left in the shop right now (optional helper)
          <input type="number" min="0" value={left} onChange={e => setLeft(e.target.value)} placeholder="e.g. 50" className="block w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F] mt-0.5" />
          {suggested != null && (
            <span className="block mt-1">
              {totalBought} bought − {leftN} left = <strong>{suggested} used</strong>{" "}
              <button type="button" onClick={() => setUsed(String(suggested))} className="underline text-[#1E3A5F]">use this</button>
            </span>
          )}
        </label>
        <label className="text-xs text-[#1E3A5F]/70">
          Pickets used in {year}
          <input type="number" min="0" value={used} onChange={e => setUsed(e.target.value)} className="block w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm text-[#1E3A5F] mt-0.5" />
        </label>
      </div>

      {costOfUsedCents != null && (
        <div className="text-sm text-[#1E3A5F] mb-1">Cost of those pickets: <strong>${(costOfUsedCents / 100).toFixed(2)}</strong></div>
      )}
      {short > 0 && <div className="text-sm text-ember mb-2">{short} of them are more than the pallets you've logged. Add the missing pallet(s) below so the cost is right.</div>}

      <div className="flex items-center gap-2 mt-3">
        <button onClick={() => save(used.trim() === "" ? null : used)} disabled={saving} className="bg-[#1E3A5F] text-white px-5 py-2 rounded-md text-sm font-semibold disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
        {msg && <span className="text-sm text-[#1E3A5F]/70">{msg}</span>}
      </div>
    </div>
  );
}
