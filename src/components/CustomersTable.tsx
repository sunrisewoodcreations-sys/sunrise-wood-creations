"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Row = { id: string; full_name: string; email: string | null; has_real_email: boolean | null; orderCount: number; totalSales: number; totalPaid: number; owed: number };
type Summary = { id: string; name: string; orders: number; quotes: number; paidCents: number };

export default function CustomersTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<Summary[] | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle(id: string) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  async function call(confirm: boolean) {
    setBusy(true); setError("");
    const res = await fetch("/api/customers/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: Array.from(selected), confirm }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok && !data.failed) { setError(data.error || "Something went wrong."); return; }
    if (!confirm) { setSummary(data.summary); setTyped(""); return; }
    if (data.failed && data.failed.length) setError(`Deleted ${data.deleted}. Couldn't delete: ${data.failed.join("; ")}`);
    else { setSelected(new Set()); setSummary(null); }
    router.refresh();
  }

  const totals = summary ? {
    orders: summary.reduce((s, c) => s + c.orders, 0),
    quotes: summary.reduce((s, c) => s + c.quotes, 0),
    paid: summary.reduce((s, c) => s + c.paidCents, 0)
  } : null;

  return (
    <div>
      {selected.size > 0 && !summary && (
        <div className="mb-3 flex items-center gap-3 bg-cream border border-[#1E3A5F]/10 rounded-lg px-4 py-2.5 text-sm">
          <span className="text-[#1E3A5F]">{selected.size} selected</span>
          <button type="button" disabled={busy} onClick={() => call(false)} className="bg-ember text-white px-3 py-1.5 rounded-md text-xs font-semibold disabled:opacity-60">Delete selected</button>
          <button type="button" onClick={() => setSelected(new Set())} className="text-xs text-[#1E3A5F]/60">Clear</button>
        </div>
      )}

      {summary && totals && (
        <div className="mb-4 border border-ember/40 bg-ember/5 rounded-xl p-4 text-sm text-[#1E3A5F]">
          <div className="font-semibold mb-2">Delete {summary.length} customer{summary.length === 1 ? "" : "s"} for good?</div>
          <ul className="mb-2 list-disc pl-5">
            {summary.map(c => (
              <li key={c.id}>{c.name}: {c.orders} order{c.orders === 1 ? "" : "s"}{c.quotes ? `, ${c.quotes} quote${c.quotes === 1 ? "" : "s"}` : ""}{c.paidCents > 0 ? `, $${(c.paidCents / 100).toFixed(2)} paid` : ""}</li>
            ))}
          </ul>
          <p className="mb-2 text-xs text-[#1E3A5F]/70">
            This also deletes their {totals.orders} order{totals.orders === 1 ? "" : "s"}{totals.quotes ? `, ${totals.quotes} quote${totals.quotes === 1 ? "" : "s"}` : ""}, invoices and login{totals.paid > 0 ? `, and removes $${(totals.paid / 100).toFixed(2)} of payments from your reports` : ""}. It can&apos;t be undone.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Type DELETE to confirm" className="border border-[#1E3A5F]/20 rounded-md px-3 py-2 text-sm bg-white" />
            <button type="button" disabled={busy || typed !== "DELETE"} onClick={() => call(true)} className="bg-ember text-white px-3 py-2 rounded-md text-xs font-semibold disabled:opacity-50">{busy ? "Deleting..." : "Delete for good"}</button>
            <button type="button" onClick={() => setSummary(null)} className="text-xs text-[#1E3A5F]/60">Cancel</button>
          </div>
        </div>
      )}
      {error && <div className="mb-3 text-sm text-ember">{error}</div>}

      <div className="overflow-x-auto bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
              <th className="px-3 py-3 w-8"></th>
              <th className="text-left px-4 py-3">Name</th>
              <th className="text-left px-4 py-3">Email</th>
              <th className="text-left px-4 py-3">Orders</th>
              <th className="text-right px-4 py-3">Sales</th>
              <th className="text-right px-4 py-3">Paid</th>
              <th className="text-right px-4 py-3">Owed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(c => (
              <tr key={c.id} className="border-t border-[#1E3A5F]/10 hover:bg-cream/60">
                <td className="px-3 py-3"><input type="checkbox" aria-label={`Select ${c.full_name}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" /></td>
                <td className="px-4 py-3"><Link href={`/admin/customers/${c.id}`} className="font-semibold text-[#1E3A5F]">{c.full_name}</Link></td>
                <td className="px-4 py-3 text-[#1E3A5F]/70">{c.has_real_email === false ? <span className="text-[#1E3A5F]/40 italic">No email on file</span> : c.email}</td>
                <td className="px-4 py-3 text-[#1E3A5F]/70">{c.orderCount}</td>
                <td className="px-4 py-3 text-right text-[#1E3A5F]/70">${c.totalSales.toFixed(2)}</td>
                <td className="px-4 py-3 text-right text-[#1E3A5F]/70">${c.totalPaid.toFixed(2)}</td>
                <td className={`px-4 py-3 text-right font-semibold ${c.owed > 0 ? "text-ember" : "text-sage"}`}>${c.owed.toFixed(2)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="px-4 py-6 text-center text-[#1E3A5F]/50">No customers found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
