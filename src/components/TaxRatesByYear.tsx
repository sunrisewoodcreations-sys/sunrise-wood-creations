"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = { year: number; michigan: number; federal: number; inheritedFrom: number | null };

function YearRow({ row }: { row: Row }) {
  const router = useRouter();
  const [mi, setMi] = useState(String(row.michigan));
  const [fed, setFed] = useState(String(row.federal));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState("");
  const dirty = mi !== String(row.michigan) || fed !== String(row.federal) || row.inheritedFrom !== null;

  async function save() {
    setState("saving"); setErr("");
    const res = await fetch("/api/tax-rates", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year: row.year, michigan: mi, federal: fed }) });
    if (res.ok) { setState("saved"); router.refresh(); } else { setState("error"); setErr((await res.json().catch(() => ({}))).error || "Couldn't save."); }
  }

  return (
    <div className="flex flex-wrap items-end gap-3 py-3 border-b border-[#1E3A5F]/10 last:border-0">
      <div className="w-14 font-display text-lg text-[#1E3A5F]">{row.year}</div>
      <div>
        <label className="block text-[11px] font-semibold text-[#1E3A5F] mb-1" htmlFor={`mi-${row.year}`}>Michigan %</label>
        <input id={`mi-${row.year}`} type="number" min="0" max="100" step="0.01" value={mi} onChange={e => { setMi(e.target.value); setState("idle"); }} className="w-24 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm" />
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-[#1E3A5F] mb-1" htmlFor={`fed-${row.year}`}>Federal %</label>
        <input id={`fed-${row.year}`} type="number" min="0" max="100" step="0.01" value={fed} onChange={e => { setFed(e.target.value); setState("idle"); }} className="w-24 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm" />
      </div>
      <button type="button" onClick={save} disabled={state === "saving" || !dirty} className="bg-[#1E3A5F] text-white px-4 py-2 rounded-md text-sm font-semibold disabled:opacity-40">
        {state === "saving" ? "Saving…" : row.inheritedFrom !== null ? `Lock in for ${row.year}` : `Save ${row.year}`}
      </button>
      {state === "saved" && <span role="status" className="text-sage text-sm font-semibold">Saved</span>}
      {state === "error" && <span role="alert" className="text-sm text-red-700">{err}</span>}
      {row.inheritedFrom !== null && <p className="basis-full text-xs text-[#1E3A5F]/55">Not set yet. For now this uses {row.inheritedFrom}&rsquo;s rates. Press &ldquo;Lock in&rdquo; to keep these numbers for {row.year} only.</p>}
    </div>
  );
}

export default function TaxRatesByYear({ rows }: { rows: Row[] }) {
  const [extra, setExtra] = useState("");
  const [added, setAdded] = useState<Row[]>([]);
  const all = [...rows, ...added.filter(a => !rows.some(r => r.year === a.year))].sort((a, b) => b.year - a.year);
  const latest = all[0];

  function addYear() {
    const y = Number(extra);
    if (!Number.isInteger(y) || y < 2000 || y > 2100 || all.some(r => r.year === y)) return;
    setAdded(a => [...a, { year: y, michigan: latest?.michigan ?? 4.25, federal: latest?.federal ?? 15.3, inheritedFrom: latest?.year ?? null }]);
    setExtra("");
  }

  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-6 max-w-lg mt-8">
      <h2 className="font-display text-xl text-[#1E3A5F] mb-1">Income tax set-aside by year</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-3">
        Each year keeps its own percentages. Changing 2027 never changes what your 2026 reports show, and the other way around. The numbers are a share of your profit, used for the &ldquo;set aside&rdquo; and take-home lines on the Reports page, report PDFs and the automatic report email.
      </p>
      {all.map(r => <YearRow key={`${r.year}-${r.michigan}-${r.federal}-${r.inheritedFrom}`} row={r} />)}
      <div className="flex items-end gap-2 mt-4">
        <div>
          <label className="block text-[11px] font-semibold text-[#1E3A5F] mb-1" htmlFor="add-year">Add another year</label>
          <input id="add-year" type="number" placeholder="2028" value={extra} onChange={e => setExtra(e.target.value)} className="w-28 border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm" />
        </div>
        <button type="button" onClick={addYear} className="border border-[#1E3A5F]/25 text-[#1E3A5F] px-4 py-2 rounded-md text-sm font-semibold">Add</button>
      </div>
      <p className="text-xs text-[#1E3A5F]/50 mt-4">
        Michigan&rsquo;s flat rate is a real number, but it doesn&rsquo;t include your exemptions. Federal depends on your whole household income, so ask your tax preparer for a number that fits you. Self-employment tax alone is 15.3%.
      </p>
    </div>
  );
}
