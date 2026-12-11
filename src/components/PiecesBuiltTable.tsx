"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function PiecesBuiltTable({ units }: { units: any[] }) {
  const router = useRouter();
  const shelf = units.filter(u => !u.order_id);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<"selected" | "all" | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  function toggle(id: string) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  const allChecked = shelf.length > 0 && shelf.every(u => selected.has(u.id));

  async function run(mode: "selected" | "all") {
    setLoading(true);
    setMsg("");
    const res = await fetch("/api/pickets/built-units", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "all" ? { all: true } : { ids: Array.from(selected) })
    });
    const b = await res.json().catch(() => ({}));
    setLoading(false);
    setConfirm(null);
    if (res.ok) {
      setSelected(new Set());
      setMsg(`Removed ${b.removed} piece(s). Their pickets are back on the pallet.`);
      router.refresh();
    } else {
      setMsg(b.error || "Couldn't remove.");
    }
  }

  return (
    <div>
      {shelf.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 mb-3">
          {confirm ? (
            <>
              <span className="text-sm text-[#1E3A5F]">
                {confirm === "all" ? "Remove ALL pieces on the shelf" : `Remove ${selected.size} selected piece(s)`} and put their pickets back?
              </span>
              <button onClick={() => run(confirm)} disabled={loading} className="bg-ember text-white rounded-md px-3 py-1.5 text-xs font-semibold">{loading ? "Removing..." : "Yes, remove"}</button>
              <button onClick={() => setConfirm(null)} className="text-xs text-[#1E3A5F]/60 underline">Cancel</button>
            </>
          ) : (
            <>
              <button onClick={() => setConfirm("selected")} disabled={selected.size === 0} className="border border-ember text-ember rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-40">
                Remove selected ({selected.size})
              </button>
              <button onClick={() => setConfirm("all")} className="bg-ember text-white rounded-md px-3 py-1.5 text-xs font-semibold">
                Remove ALL on the shelf ({shelf.length})
              </button>
            </>
          )}
        </div>
      )}
      {msg && <p className="text-sm text-[#1E3A5F] mb-3">{msg}</p>}
      <div className="overflow-x-auto bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
              <th className="px-4 py-3 w-8">
                <input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(shelf.map(u => u.id)))} aria-label="Select all on the shelf" />
              </th>
              <th className="text-left px-4 py-3">Piece</th>
              <th className="text-right px-4 py-3">Pickets</th>
              <th className="text-right px-4 py-3">Cost</th>
              <th className="text-left px-4 py-3">Status</th>
              <th className="text-left px-4 py-3">Built</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u: any) => (
              <tr key={u.id} className="border-t border-[#1E3A5F]/10">
                <td className="px-4 py-3">{!u.order_id && <input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u.id)} />}</td>
                <td className="px-4 py-3 text-[#1E3A5F]">{u.products?.name || "Deleted product"}</td>
                <td className="px-4 py-3 text-right text-[#1E3A5F]/70">{u.pickets_used || "—"}</td>
                <td className="px-4 py-3 text-right text-[#1E3A5F]/70">${(u.cost_cents / 100).toFixed(2)}</td>
                <td className="px-4 py-3 text-[#1E3A5F]/70">
                  {u.order_id ? <Link href={`/admin/orders/${u.order_id}`} className="font-semibold text-[#1E3A5F] hover:underline">For {u.orders?.title || "an order"}</Link> : "On the shelf"}
                </td>
                <td className="px-4 py-3 text-[#1E3A5F]/50 text-xs font-mono">{new Date(u.built_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
