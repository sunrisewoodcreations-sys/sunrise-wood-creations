"use client";

import { useState } from "react";

export default function QuarterlyReportCard({ years, defaultYear, defaultQuarter }: { years: number[]; defaultYear: number; defaultQuarter: number }) {
  const [year, setYear] = useState(defaultYear);
  const [quarter, setQuarter] = useState(defaultQuarter);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [err, setErr] = useState("");

  async function email() {
    setState("sending"); setErr("");
    const res = await fetch("/api/reports/quarterly", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, quarter }) });
    if (res.ok) setState("sent"); else { setState("error"); setErr((await res.json().catch(() => ({}))).error || "Couldn't send it."); }
  }

  return (
    <div className="mb-8 bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm p-5">
      <h2 className="font-display text-lg text-[#1E3A5F] mb-1">Quarterly report and tax due dates</h2>
      <p className="text-sm text-[#1E3A5F]/60 mb-4">
        Total sales, sales tax owed, income tax set aside, and when each is due. It&rsquo;s emailed automatically the day after each quarter ends, and you get a reminder a week before each due date. Pick any past quarter to get it again.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-semibold text-[#1E3A5F] mb-1" htmlFor="q-year">Year</label>
          <select id="q-year" value={year} onChange={e => { setYear(Number(e.target.value)); setState("idle"); }} className="border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm">
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#1E3A5F] mb-1" htmlFor="q-quarter">Quarter</label>
          <select id="q-quarter" value={quarter} onChange={e => { setQuarter(Number(e.target.value)); setState("idle"); }} className="border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm">
            <option value={1}>Q1 (Jan–Mar)</option><option value={2}>Q2 (Apr–Jun)</option><option value={3}>Q3 (Jul–Sep)</option><option value={4}>Q4 (Oct–Dec)</option>
          </select>
        </div>
        <a href={`/api/reports/quarterly?year=${year}&quarter=${quarter}`} target="_blank" rel="noreferrer" className="bg-[#1E3A5F] text-white rounded-md px-4 py-2 text-sm font-semibold">Download Q{quarter} {year} (PDF)</a>
        <button type="button" onClick={email} disabled={state === "sending"} className="border border-[#1E3A5F]/25 text-[#1E3A5F] rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-60">
          {state === "sending" ? "Sending…" : "Email it to me"}
        </button>
        {state === "sent" && <span role="status" className="text-sage text-sm font-semibold">Sent to your report email.</span>}
        {state === "error" && <span role="alert" className="text-sm text-red-700">{err}</span>}
      </div>
    </div>
  );
}
