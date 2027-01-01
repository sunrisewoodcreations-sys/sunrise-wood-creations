"use client";

import { useState } from "react";

export default function YearEndReportCard({ years, defaultYear }: { years: number[]; defaultYear: number }) {
  const [year, setYear] = useState(defaultYear);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [err, setErr] = useState("");

  async function email() {
    setState("sending"); setErr("");
    const res = await fetch("/api/reports/year-end", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year }) });
    if (res.ok) setState("sent"); else { setState("error"); setErr((await res.json().catch(() => ({}))).error || "Couldn't send it."); }
  }

  return (
    <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Year-end report</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        Total sales with sales tax included, the sales tax you collected, sales without tax, costs and gross profit, month by month. It&rsquo;s also emailed to you automatically every January 1 for the year that just ended.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-semibold text-[#1E3A5F] mb-1" htmlFor="ye-year">Year</label>
          <select id="ye-year" value={year} onChange={e => { setYear(Number(e.target.value)); setState("idle"); }} className="border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm">
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <a href={`/api/reports/year-end?year=${year}`} target="_blank" rel="noreferrer" className="bg-[#1E3A5F] text-white rounded-md px-4 py-2 text-sm font-semibold">Download {year} report (PDF)</a>
        <button type="button" onClick={email} disabled={state === "sending"} className="border border-[#1E3A5F]/25 text-[#1E3A5F] rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-60">
          {state === "sending" ? "Sending…" : "Email it to me"}
        </button>
        {state === "sent" && <span role="status" className="text-sage text-sm font-semibold">Sent to your report email.</span>}
        {state === "error" && <span role="alert" className="text-sm text-red-700">{err}</span>}
      </div>
    </div>
  );
}
