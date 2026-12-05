"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Customer = { id: string; full_name: string; email: string | null; address: string | null; phone: string | null };
type Visit = { id: string; visit_date: string; visit_time: string; duration_minutes: number; address: string | null; notes: string | null; customerName: string; phone: string | null };

const inputCls = "w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm bg-white";
const DURATIONS = [30, 45, 60, 90, 120];

function fmtTime(t: string) {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

// Admin only: book an in-person quote (like measuring for a planter). It
// shows here, blocks the time for customers, and emails a reminder 30
// minutes before with the address.
export default function InPersonQuotes({ customers, visits, todayStr }: { customers: Customer[]; visits: Visit[]; todayStr: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(60);
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);

  const matches = customers.filter(c => !search || (c.full_name + " " + (c.email || "")).toLowerCase().includes(search.toLowerCase())).slice(0, 8);

  function pick(c: Customer) {
    setCustomerId(c.id);
    setSearch(c.full_name);
    setAddress(c.address || "");
  }

  async function save(force = false) {
    setError(""); setConflict(false);
    setSaving(true);
    const res = await fetch("/api/in-person-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId, date, time, durationMinutes: duration, address, notes, force })
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setError(data.error || "Couldn't save."); setConflict(!!data.conflict); return; }
    setOpen(false); setSearch(""); setCustomerId(""); setDate(""); setTime(""); setAddress(""); setNotes(""); setDuration(60);
    router.refresh();
  }

  async function setStatus(id: string, status: "done" | "cancelled") {
    await fetch(`/api/in-person-quotes/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    router.refresh();
  }

  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-5 mb-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-[#1E3A5F]">In-person quotes</h2>
        {!open && <button type="button" onClick={() => setOpen(true)} className="bg-[#1E3A5F] text-white px-3 py-2 rounded-md text-sm font-semibold">+ Add</button>}
      </div>

      {visits.length === 0 && !open && <p className="text-sm text-[#1E3A5F]/50">None scheduled. Add one when you&apos;re going to measure or look at a job in person.</p>}

      {visits.map(v => (
        <div key={v.id} className="border-t border-[#1E3A5F]/10 py-3 first:border-0 first:pt-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#1E3A5F]">
                {v.visit_date === todayStr ? "Today" : new Date(v.visit_date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · {fmtTime(v.visit_time)}
                <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber/25 text-[#1E3A5F]">In-person quote</span>
              </div>
              <div className="text-sm text-[#1E3A5F]/80">{v.customerName}{v.phone ? ` · ${v.phone}` : ""} · about {v.duration_minutes} min</div>
              {v.address && (
                <div className="mt-0.5">
                  <div className="text-xs text-[#1E3A5F]/70">📍 {v.address}</div>
                  <div className="flex gap-2 mt-1">
                    <a href={`https://maps.apple.com/?daddr=${encodeURIComponent(v.address)}`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-full bg-[#1E3A5F] text-white text-xs font-semibold">Open in Apple Maps</a>
                    <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(v.address)}`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-full bg-[#1E3A5F]/10 text-[#1E3A5F] text-xs font-semibold">Open in Google Maps</a>
                  </div>
                </div>
              )}
              {v.notes && <div className="text-xs text-[#1E3A5F]/60 mt-0.5">{v.notes}</div>}
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setStatus(v.id, "done")} className="text-xs font-semibold text-sage">Done</button>
              <button type="button" onClick={() => setStatus(v.id, "cancelled")} className="text-xs font-semibold text-ember">Cancel</button>
            </div>
          </div>
        </div>
      ))}

      {open && (
        <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-3 mt-2 max-w-xl">
          <div>
            <label className="block text-xs text-[#1E3A5F]/50 mb-1">Customer</label>
            <input className={inputCls} value={search} onChange={e => { setSearch(e.target.value); setCustomerId(""); }} placeholder="Start typing a name" />
            {!customerId && search && (
              <div className="border border-[#1E3A5F]/15 rounded-md mt-1 bg-white">
                {matches.length === 0 ? <div className="px-3 py-2 text-sm text-[#1E3A5F]/50">No match. Add them as a customer first.</div> : matches.map(c => (
                  <button key={c.id} type="button" onClick={() => pick(c)} className="block w-full text-left px-3 py-2 text-sm hover:bg-cream">{c.full_name}{c.email ? <span className="text-[#1E3A5F]/40"> · {c.email}</span> : null}</button>
                ))}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#1E3A5F]/50 mb-1">Date</label>
              <input type="date" className={inputCls} value={date} min={todayStr} onChange={e => setDate(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs text-[#1E3A5F]/50 mb-1">Time</label>
              <input type="time" className={inputCls} value={time} onChange={e => setTime(e.target.value)} required />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#1E3A5F]/50 mb-1">How long</label>
            <select className={inputCls} value={duration} onChange={e => setDuration(Number(e.target.value))}>
              {DURATIONS.map(d => <option key={d} value={d}>{d} minutes</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#1E3A5F]/50 mb-1">Address (from their customer info, change if needed)</label>
            <input className={inputCls} value={address} onChange={e => setAddress(e.target.value)} placeholder="Street, city" />
          </div>
          <div>
            <label className="block text-xs text-[#1E3A5F]/50 mb-1">Notes (optional)</label>
            <input className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Measure the front porch for 2 planters" maxLength={500} />
          </div>
          {error && <div className="text-sm text-ember">{error}</div>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving || !customerId} className="bg-[#1E3A5F] text-white px-4 py-2 rounded-md text-sm font-semibold disabled:opacity-50">{saving ? "Saving..." : "Save"}</button>
            {conflict && <button type="button" disabled={saving} onClick={() => save(true)} className="border border-[#1E3A5F]/30 text-[#1E3A5F] px-4 py-2 rounded-md text-sm font-semibold">Add anyway</button>}
            <button type="button" onClick={() => setOpen(false)} className="text-sm text-[#1E3A5F]/60 px-2">Cancel</button>
          </div>
          <p className="text-xs text-[#1E3A5F]/50">Customers can&apos;t schedule over this time, and you&apos;ll get an email 30 minutes before with the address.</p>
        </form>
      )}
    </div>
  );
}
