"use client";

import { useEffect, useMemo, useState } from "react";
import { parseCsv } from "@/lib/csvParse";
import { classifyFile, planWaveImport, Parsed } from "@/lib/waveImport";

type Kind = "invoices" | "items" | "customers";
const LABEL: Record<Kind, string> = { invoices: "Invoices and payments", items: "Invoice line items", customers: "Customers" };
type Renumber = { invoiceId: string; customer: string; from: number; to: number };

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

export default function WaveImporter() {
  const [files, setFiles] = useState<Partial<Record<Kind, Parsed>>>({});
  const [names, setNames] = useState<Partial<Record<Kind, string>>>({});
  const [unknown, setUnknown] = useState<string[]>([]);
  const [server, setServer] = useState<{ renumber: Renumber[]; alreadyImported: string[] } | null>(null);
  const [serverErr, setServerErr] = useState("");
  const [ok, setOk] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [result, setResult] = useState<string>("");

  async function onPick(list: FileList | null) {
    if (!list) return;
    const next = { ...files };
    const nextNames = { ...names };
    const bad: string[] = [];
    for (const f of Array.from(list)) {
      if (/\.xlsx?$/i.test(f.name)) { bad.push(`${f.name} is an Excel file. Download it from Google Sheets as CSV instead.`); continue; }
      const p = parseCsv(await f.text());
      const kind = classifyFile(p);
      if (kind === "unknown") { bad.push(`${f.name}: I don't recognise this file.`); continue; }
      next[kind] = p;
      nextNames[kind] = f.name;
    }
    setFiles(next); setNames(nextNames); setUnknown(bad);
    setServer(null); setServerErr(""); setOk(false); setResult(""); setProblems([]);
  }

  const plan = useMemo(() => (files.invoices ? planWaveImport(files) : null), [files]);

  // Ask the server what it would have to move around (existing invoices) and what is already in.
  useEffect(() => {
    if (!plan || plan.errors.length) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/admin/import-wave", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "plan", files }) });
        const j = await r.json();
        if (cancelled) return;
        if (!r.ok) setServerErr(j.error || "Couldn't check the database"); else setServer({ renumber: j.renumber, alreadyImported: j.alreadyImported });
      } catch (e: any) { if (!cancelled) setServerErr(e?.message || "Couldn't check the database"); }
    })();
    return () => { cancelled = true; };
  }, [plan, files]);

  async function call(action: string, extra: Record<string, unknown> = {}) {
    const r = await fetch("/api/admin/import-wave", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, files, ...extra }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Step "${action}" failed`);
    return j;
  }

  async function runImport() {
    if (!plan) return;
    setRunning(true); setProblems([]); setResult("");
    const probs: string[] = [];
    try {
      let created = 0, found = 0;
      for (let off = 0; ; ) {
        setProgress(`Customers ${Math.min(off, plan.customers.length)} of ${plan.customers.length}…`);
        const j = await call("customers", { offset: off, limit: 10 });
        created += j.created; found += j.found; probs.push(...j.problems);
        if (j.done) break; off = j.next;
      }
      setProgress("Renumbering your existing invoices…");
      const rn = await call("renumber");
      let made = 0, skipped = 0;
      for (let off = 0; ; ) {
        setProgress(`Orders ${Math.min(off, plan.orders.length)} of ${plan.orders.length}…`);
        const j = await call("orders", { offset: off, limit: 4 });
        made += j.created; skipped += j.skipped; probs.push(...j.problems);
        if (j.done) break; off = j.next;
      }
      setProgress("Redrawing your existing invoices with their new numbers…");
      const fin = await call("finish");
      probs.push(...fin.problems);
      setResult(`Done. ${made} orders imported${skipped ? ` (${skipped} were already in and skipped)` : ""}, ${created} customers added${found ? ` (${found} already existed)` : ""}, ${rn.moved} existing invoice(s) renumbered, ${fin.redrawn} redrawn. No emails were sent.`);
    } catch (e: any) {
      probs.push(e?.message || "Something went wrong");
      setResult("Stopped early. You can press Import again: anything already imported is skipped, so nothing doubles up.");
    }
    setProblems(probs); setProgress(""); setRunning(false);
  }

  const flagged = plan?.orders.filter(o => o.flags.length) || [];
  const already = new Set(server?.alreadyImported || []);

  return (
    <div className="max-w-4xl">
      <div className="mb-4 bg-amber/10 border border-amber/30 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
        Add your Wave files below. Nothing is saved until you press Import at the bottom, and no emails are ever sent.
      </div>

      <label className="block text-sm font-semibold text-[#1E3A5F] mb-1">Choose your Wave files (you can pick all three at once)</label>
      <input type="file" multiple accept=".csv,text/csv" onChange={e => onPick(e.target.files)} className="text-sm mb-3" disabled={running} />

      <div className="grid sm:grid-cols-3 gap-3 mb-4 text-sm">
        {(["invoices", "items", "customers"] as Kind[]).map(k => (
          <div key={k} className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white">
            <div className="text-xs text-[#1E3A5F]/60">{LABEL[k]}</div>
            <div className={files[k] ? "font-semibold text-[#1E3A5F]" : "text-[#1E3A5F]/40"}>
              {files[k] ? `✓ ${files[k]!.rows.length} rows` : k === "invoices" ? "needed" : "optional"}
            </div>
            {names[k] && <div className="text-xs text-[#1E3A5F]/50 break-all">{names[k]}</div>}
          </div>
        ))}
      </div>
      {unknown.map(u => <p key={u} className="text-sm text-ember mb-1">{u}</p>)}

      {plan?.errors.map(e => <p key={e} className="text-sm text-ember mb-2">{e}</p>)}

      {plan && !plan.errors.length && (
        <div className="mt-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-sm">
            {[["Orders", plan.orders.length], ["Total with tax", money(plan.totalCents)], ["Customers", plan.customers.length], ["Customers skipped", plan.skippedCustomers.length]].map(([l, v]) => (
              <div key={String(l)} className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white"><div className="text-xs text-[#1E3A5F]/60">{l}</div><div className="font-semibold text-[#1E3A5F]">{v}</div></div>
            ))}
          </div>

          <p className="text-sm text-[#1E3A5F]/80 mb-3">
            Invoice numbers: your {plan.orders.length} Wave orders get <b>2026-{plan.orders[0]?.invoiceNumber}</b> to <b>2026-{plan.orders[plan.orders.length - 1]?.invoiceNumber}</b>, oldest first. Every order is saved as picked up and paid, with its original date.
          </p>

          {plan.skippedCustomers.length > 0 && (
            <p className="text-sm text-[#1E3A5F]/70 mb-3">Not imported (no invoice or a test): {plan.skippedCustomers.map(s => s.name).join(", ")}.</p>
          )}
          {plan.warnings.length > 0 && <ul className="mb-3 text-sm text-ember list-disc pl-5">{plan.warnings.map(w => <li key={w}>{w}</li>)}</ul>}

          {serverErr && <p className="text-sm text-ember mb-3">{serverErr}</p>}
          {server && server.renumber.length > 0 && (
            <div className="mb-4 border border-[#1E3A5F]/10 rounded-lg p-3 bg-white">
              <div className="text-sm font-semibold text-[#1E3A5F] mb-1">Your existing invoices will move to the end of the list</div>
              <ul className="text-sm text-[#1E3A5F]/80">
                {server.renumber.map(r => <li key={r.invoiceId}>{r.customer || "Customer"}: 2026-{r.from} → <b>2026-{r.to}</b> (the PDF is redrawn, no email)</li>)}
              </ul>
              <p className="text-xs text-[#1E3A5F]/60 mt-2">If any of these are test orders (like Andrew Mcdaniel), delete them first so they don't take a number.</p>
            </div>
          )}
          {server && server.alreadyImported.length > 0 && (
            <p className="text-sm text-[#1E3A5F]/70 mb-3">{server.alreadyImported.length} of these invoices are already imported and will be skipped.</p>
          )}

          {flagged.length > 0 && (
            <div className="mb-4 border border-[#1E3A5F]/10 rounded-lg overflow-x-auto">
              <div className="px-3 py-2 text-sm font-semibold text-[#1E3A5F]">Orders I adjusted ({flagged.length})</div>
              <table className="w-full text-sm">
                <tbody>
                  {flagged.map(o => (
                    <tr key={o.wave} className="border-t border-[#1E3A5F]/10 align-top">
                      <td className="px-3 py-2 whitespace-nowrap">Wave #{o.wave}</td><td className="px-3 py-2">{o.customer}</td>
                      <td className="px-3 py-2 text-xs text-[#1E3A5F]/70">{o.flags.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="border border-[#1E3A5F]/10 rounded-lg overflow-x-auto mb-4">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
                <th className="text-left px-3 py-2">New #</th><th className="text-left px-3 py-2">Wave #</th><th className="text-left px-3 py-2">Date</th>
                <th className="text-left px-3 py-2">Customer</th><th className="text-right px-3 py-2">Total</th><th className="text-left px-3 py-2">Items</th>
              </tr></thead>
              <tbody>
                {plan.orders.slice(0, 12).map(o => (
                  <tr key={o.wave} className="border-t border-[#1E3A5F]/10 align-top">
                    <td className="px-3 py-2">{o.invoiceNumber}</td><td className="px-3 py-2">{o.wave}{already.has(o.wave) ? " ✓" : ""}</td><td className="px-3 py-2">{o.date}</td>
                    <td className="px-3 py-2">{o.customer}</td><td className="px-3 py-2 text-right">{money(o.totalCents)}</td>
                    <td className="px-3 py-2 text-xs text-[#1E3A5F]/70">{o.lines.map(l => `${l.qty} × ${l.title}${l.unitCents < 0 ? ` (${money(l.unitCents)})` : ""}`).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {plan.orders.length > 12 && <p className="text-xs text-[#1E3A5F]/50 mb-4">Showing the first 12 of {plan.orders.length}.</p>}

          <label className="flex items-start gap-2 text-sm text-[#1E3A5F] mb-3">
            <input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} className="mt-1" disabled={running} />
            <span>This looks right. I've deleted any test orders. Import these orders and customers into the website.</span>
          </label>
          <button
            onClick={runImport}
            disabled={!ok || running || !server}
            className="bg-[#1E3A5F] text-white rounded-md px-5 py-2.5 text-sm font-semibold disabled:opacity-40"
          >
            {running ? "Importing…" : "Import"}
          </button>
          {progress && <p className="text-sm text-[#1E3A5F] mt-3">{progress} Please keep this page open.</p>}
          {result && <p className="text-sm font-semibold text-[#1E3A5F] mt-3">{result}</p>}
          {problems.length > 0 && (
            <ul className="mt-3 text-sm text-ember list-disc pl-5">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          )}
        </div>
      )}
    </div>
  );
}
