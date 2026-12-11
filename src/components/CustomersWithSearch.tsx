"use client";

import { useMemo, useState } from "react";
import CustomersTable from "@/components/CustomersTable";

type Row = { id: string; full_name: string; email: string | null; phone?: string | null; has_real_email: boolean | null; orderCount: number; totalSales: number; totalPaid: number; owed: number };

const fold = (s: string | null | undefined) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Search as you type: names that start with what you typed come first, then
// names with a word that starts with it, then anything that contains it
// (name, email or phone).
function rank(r: Row, q: string): number {
  const name = fold(r.full_name);
  if (name.startsWith(q)) return 0;
  if (name.split(/\s+/).some(w => w.startsWith(q))) return 1;
  if (name.includes(q)) return 2;
  if (fold(r.email).includes(q) || fold(r.phone).replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000") || fold(r.phone).includes(q)) return 3;
  return -1;
}

export default function CustomersWithSearch({ rows, initialQuery, children }: { rows: Row[]; initialQuery: string; children: React.ReactNode }) {
  const [q, setQ] = useState(initialQuery);
  const shown = useMemo(() => {
    const query = fold(q.trim());
    if (!query) return rows;
    return rows
      .map((r, i) => ({ r, i, k: rank(r, query) }))
      .filter(x => x.k >= 0)
      .sort((a, b) => a.k - b.k || a.i - b.i)
      .map(x => x.r);
  }, [rows, q]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
          placeholder="Search customers by name, email, or phone..."
          autoComplete="off"
          className="flex-1 min-w-[240px] px-3 py-2.5 border border-[#1E3A5F]/15 rounded-md text-sm"
        />
        <a
          href="/api/export/customers"
          className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-2 rounded-md text-xs font-semibold hover:bg-cream whitespace-nowrap"
        >
          Export CSV
        </a>
      </div>
      {children}
      {q.trim() && <p className="text-xs text-[#1E3A5F]/60 mb-2">{shown.length} customer{shown.length === 1 ? "" : "s"} match “{q.trim()}”</p>}
      <CustomersTable rows={shown} />
    </div>
  );
}
