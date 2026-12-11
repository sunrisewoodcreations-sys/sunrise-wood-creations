"use client";

import { useMemo, useState } from "react";
import { parseCsv, parseMoney } from "@/lib/csvParse";

type Parsed = { headers: string[]; rows: Record<string, string>[] };

// Guess which column is which from common names (Wave and other tools).
const GUESS: Record<string, RegExp> = {
  number: /invoice\s*(number|#|no\.?)|^number$|^invoice$|^#$/i,
  customer: /customer|client|bill\s*to/i,
  date: /invoice\s*date|issue\s*date|^date$|created/i,
  total: /^(invoice\s*)?total|grand\s*total|^amount$|total\s*amount/i,
  paid: /amount\s*paid|paid\s*amount|^(invoice\s*)?paid$|payments?\s*received/i,
  status: /status/i,
  email: /e-?mail/i,
  itemName: /^item\s*name$|^product(\s*name)?$|^item$/i,
  itemQty: /quantity|qty/i,
  itemPrice: /^unit\s*price$|^price$/i,
  itemAmount: /item\s*total\s*with\s*tax|^line\s*total$/i,
  cName: /^company$|customer\s*name|^name$|^customer$|display\s*name/i,
  cFirst: /^first\s*name$|^firstname$/i,
  cLast: /^last\s*name$|^lastname$/i,
  cCreated: /^createdat$|created/i,
  cEmail: /e-?mail/i,
  cPhone: /^phone$|^mobile$|phone|mobile|cell|tel/i,
  cAddress: /^billingaddress1$|billing\s*address\s*1|^address|address\s*line\s*1|street/i,
  cCity: /^billingcity$|billing\s*city|city|town/i,
  cState: /^billingprovince$|billing\s*(province|state)|state|province/i,
  cZip: /^billingpostalcode$|billing\s*postal|zip|postal/i
};
function guess(headers: string[], key: string): string {
  const re = GUESS[key];
  return headers.find(h => re.test(h)) || "";
}

const INVOICE_FIELDS: [string, string][] = [
  ["number", "Invoice number"], ["customer", "Customer name"], ["email", "Customer email (optional)"],
  ["date", "Invoice date"], ["total", "Invoice total"], ["paid", "Amount paid (optional)"], ["status", "Status (optional)"]
];
const ITEM_FIELDS: [string, string][] = [
  ["number", "Invoice number"], ["itemName", "Item / product"], ["itemQty", "Quantity"], ["itemPrice", "Unit price"], ["itemAmount", "Line amount (optional)"]
];

const CUSTOMER_FIELDS: [string, string][] = [
  ["cName", "Customer name (Wave puts it in \"company\")"], ["cFirst", "First name (used instead if filled in)"], ["cLast", "Last name (used instead if filled in)"], ["cEmail", "Email (optional)"], ["cPhone", "Phone (optional)"],
  ["cAddress", "Street address (optional)"], ["cCity", "City (optional)"], ["cState", "State (optional)"], ["cZip", "ZIP (optional)"]
];

function FilePick({ label, onParsed }: { label: string; onParsed: (p: Parsed | null, name: string) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="mb-4">
      <label className="block text-sm font-semibold text-[#1E3A5F] mb-1">{label}</label>
      <input
        type="file"
        accept=".csv,text/csv"
        onChange={async e => {
          const f = e.target.files?.[0];
          setErr("");
          if (!f) { setName(""); onParsed(null, ""); return; }
          if (/\.xlsx?$/i.test(f.name)) { setErr("That's an Excel file. In Wave choose the CSV version of the export, or open it in Excel and Save As → CSV."); onParsed(null, ""); return; }
          const parsed = parseCsv(await f.text());
          setName(f.name);
          onParsed(parsed, f.name);
        }}
        className="text-sm"
      />
      {name && <div className="text-xs text-[#1E3A5F]/60 mt-1">{name}</div>}
      {err && <div className="text-xs text-ember mt-1">{err}</div>}
    </div>
  );
}

function Mapper({ fields, headers, map, setMap }: { fields: [string, string][]; headers: string[]; map: Record<string, string>; setMap: (m: Record<string, string>) => void }) {
  return (
    <div className="grid sm:grid-cols-2 gap-x-4 gap-y-2 mb-4">
      {fields.map(([k, label]) => (
        <label key={k} className="text-xs text-[#1E3A5F]/70">
          {label}
          <select value={map[k] || ""} onChange={e => setMap({ ...map, [k]: e.target.value })} className="block w-full border border-[#1E3A5F]/15 rounded-md px-2 py-1.5 text-sm text-[#1E3A5F] mt-0.5">
            <option value="">— not in file —</option>
            {headers.map(h => <option key={h} value={h}>{h}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

export default function ImportOrdersPreview() {
  const [inv, setInv] = useState<Parsed | null>(null);
  const [items, setItems] = useState<Parsed | null>(null);
  const [invMap, setInvMap] = useState<Record<string, string>>({});
  const [itemMap, setItemMap] = useState<Record<string, string>>({});
  const [cust, setCust] = useState<Parsed | null>(null);
  const [custMap, setCustMap] = useState<Record<string, string>>({});

  function onInv(p: Parsed | null) {
    setInv(p);
    if (p) setInvMap(Object.fromEntries(INVOICE_FIELDS.map(([k]) => [k, guess(p.headers, k)])));
  }
  function onItems(p: Parsed | null) {
    setItems(p);
    if (p) setItemMap(Object.fromEntries(ITEM_FIELDS.map(([k]) => [k, guess(p.headers, k === "number" ? "number" : k)])));
  }

  function onCust(p: Parsed | null) {
    setCust(p);
    if (p) setCustMap(Object.fromEntries(CUSTOMER_FIELDS.map(([k]) => [k, guess(p.headers, k)])));
  }

  const custSummary = useMemo(() => {
    if (!cust || (!custMap.cName && !custMap.cFirst)) return null;
    const rows = cust.rows.map(r => ({
      name: ([custMap.cFirst ? r[custMap.cFirst] : "", custMap.cLast ? r[custMap.cLast] : ""].map(v => (v || "").trim()).filter(Boolean).join(" ") || (r[custMap.cName] || "").trim()),
      email: custMap.cEmail ? (r[custMap.cEmail] || "").trim() : "",
      phone: custMap.cPhone ? (r[custMap.cPhone] || "").trim() : "",
      address: [custMap.cAddress, custMap.cCity, custMap.cState, custMap.cZip].map(k => (k ? (r[k] || "").trim() : "")).filter(Boolean).join(", ")
    })).filter(c => c.name);
    const nameCount: Record<string, number> = {};
    rows.forEach(c => { const k = c.name.toLowerCase(); nameCount[k] = (nameCount[k] || 0) + 1; });
    const emailCount: Record<string, number> = {};
    rows.forEach(c => { if (c.email) { const k = c.email.toLowerCase(); emailCount[k] = (emailCount[k] || 0) + 1; } });
    const looksTest = rows.filter(c => /^test\b/i.test(c.name)).length;
    const dupNames = Object.values(nameCount).filter(n => n > 1).length;
    const dupEmails = Object.values(emailCount).filter(n => n > 1).length;
    const invNames = new Set((inv?.rows || []).map(r => (invMap.customer ? r[invMap.customer] : "").trim().toLowerCase()).filter(Boolean));
    const known = new Set(rows.map(c => c.name.toLowerCase()));
    const invoiceOnly = Array.from(invNames).filter(n => !known.has(n)).length;
    const noInvoice = rows.filter(c => !invNames.has(c.name.toLowerCase())).length;
    return {
      rows,
      withEmail: rows.filter(c => c.email).length,
      withPhone: rows.filter(c => c.phone).length,
      withAddress: rows.filter(c => c.address).length,
      looksTest, dupNames, dupEmails, invoiceOnly: inv ? invoiceOnly : null, noInvoice: inv ? noInvoice : null
    };
  }, [cust, custMap, inv, invMap]);

  const summary = useMemo(() => {
    if (!inv) return null;
    const g = (r: Record<string, string>, k: string) => (invMap[k] ? r[invMap[k]] : "") || "";
    const itemsBy: Record<string, { name: string; qty: number; price: number | null; amount: number | null }[]> = {};
    if (items && itemMap.number) {
      for (const r of items.rows) {
        const n = r[itemMap.number];
        if (!n) continue;
        (itemsBy[n] ||= []).push({
          name: itemMap.itemName ? r[itemMap.itemName] : "",
          qty: itemMap.itemQty ? (parseMoney(r[itemMap.itemQty]) ?? 1) : 1,
          price: itemMap.itemPrice ? parseMoney(r[itemMap.itemPrice]) : null,
          amount: itemMap.itemAmount ? parseMoney(r[itemMap.itemAmount]) : null
        });
      }
    }
    // Wave adds an extra row when an invoice was paid in more than one payment.
    // Those extra rows have an invoice number but no total, so they are not new invoices.
    const seenNumbers = new Set<string>();
    const invRows = inv.rows.filter(r => {
      const num = g(r, "number");
      const hasTotal = parseMoney(g(r, "total")) != null;
      if (num && seenNumbers.has(num) && !hasTotal) return false;
      if (num) seenNumbers.add(num);
      return true;
    });
    const orders = invRows.map(r => {
      const number = g(r, "number");
      return { number, customer: g(r, "customer"), date: g(r, "date"), total: parseMoney(g(r, "total")), paid: parseMoney(g(r, "paid")), status: g(r, "status"), items: itemsBy[number] || [] };
    }).filter(o => o.number || o.customer || o.total != null);
    const customers = new Set(orders.map(o => o.customer.trim().toLowerCase()).filter(Boolean));
    const sum = orders.reduce((a, o) => a + (o.total || 0), 0);
    const warnings: string[] = [];
    const noCustomer = orders.filter(o => !o.customer).length;
    if (noCustomer) warnings.push(`${noCustomer} invoice(s) have no customer name.`);
    const noTotal = orders.filter(o => o.total == null).length;
    if (noTotal) warnings.push(`${noTotal} invoice(s) have no readable total.`);
    const noDate = orders.filter(o => !o.date).length;
    if (noDate) warnings.push(`${noDate} invoice(s) have no date.`);
    if (items && orders.every(o => o.items.length === 0)) warnings.push("None of the items matched an invoice number. Check the invoice number column in both files.");
    if (items && itemMap.itemAmount) {
      const off = orders.filter(o => o.items.length && o.total != null && o.items.every(it => it.amount != null) && Math.abs(o.items.reduce((a, it) => a + (it.amount || 0), 0) - o.total) > 0.05).map(o => o.number);
      if (off.length) warnings.push(`${off.length} invoice(s) have items that don't add up to the invoice total (${off.slice(0, 8).join(", ")}${off.length > 8 ? ", …" : ""}). The invoice total is what gets used.`);
    }
    const noItems = orders.filter(o => !o.items.length).length;
    if (items && noItems) warnings.push(`${noItems} invoice(s) have no items in the items file.`);
    const dupes = orders.length - new Set(orders.map(o => o.number)).size;
    if (dupes > 0) warnings.push(`${dupes} duplicate invoice number(s).`);
    return { orders, customers: customers.size, sum, warnings };
  }, [inv, items, invMap, itemMap]);

  return (
    <div className="max-w-4xl">
      <div className="mb-4 bg-amber/10 border border-amber/30 rounded-md px-3 py-2 text-sm text-[#1E3A5F]">
        This page only checks that your files read correctly. It does not save anything or send any emails yet.
      </div>

      <FilePick label="1. Invoices file (from Wave)" onParsed={p => onInv(p)} />
      {inv && <Mapper fields={INVOICE_FIELDS} headers={inv.headers} map={invMap} setMap={setInvMap} />}

      <FilePick label="2. Customers file (from Wave, optional)" onParsed={p => onCust(p)} />
      {cust && <Mapper fields={CUSTOMER_FIELDS} headers={cust.headers} map={custMap} setMap={setCustMap} />}
      {custSummary && (
        <div className="mb-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3 text-sm">
            {[["Customers", custSummary.rows.length], ["With email", custSummary.withEmail], ["With phone", custSummary.withPhone], ["With address", custSummary.withAddress]].map(([l, v]) => (
              <div key={String(l)} className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white"><div className="text-xs text-[#1E3A5F]/60">{l}</div><div className="font-semibold text-[#1E3A5F]">{v}</div></div>
            ))}
          </div>
          {custSummary.looksTest > 0 && <p className="mb-2 text-sm text-ember">{custSummary.looksTest} customer(s) named "Test" will be skipped when importing.</p>}
          {(custSummary.noInvoice ?? 0) > 0 && <p className="mb-2 text-sm text-ember">{custSummary.noInvoice} customer(s) have no invoice and will be skipped, so only customers who bought something are imported.</p>}
          {(custSummary.dupNames > 0 || custSummary.dupEmails > 0 || (custSummary.invoiceOnly ?? 0) > 0) && (
            <ul className="mb-3 text-sm text-ember list-disc pl-5">
              {custSummary.dupNames > 0 && <li>{custSummary.dupNames} name(s) appear more than once.</li>}
              {custSummary.dupEmails > 0 && <li>{custSummary.dupEmails} email(s) are used by more than one customer.</li>}
              {(custSummary.invoiceOnly ?? 0) > 0 && <li>{custSummary.invoiceOnly} customer name(s) on invoices aren't in the customers file.</li>}
            </ul>
          )}
          <div className="border border-[#1E3A5F]/10 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
                <th className="text-left px-3 py-2">Name</th><th className="text-left px-3 py-2">Email</th><th className="text-left px-3 py-2">Phone</th><th className="text-left px-3 py-2">Address</th>
              </tr></thead>
              <tbody>
                {custSummary.rows.slice(0, 10).map((c, i) => (
                  <tr key={i} className="border-t border-[#1E3A5F]/10">
                    <td className="px-3 py-2">{c.name}</td><td className="px-3 py-2">{c.email || "—"}</td><td className="px-3 py-2">{c.phone || "—"}</td><td className="px-3 py-2 text-xs">{c.address || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {custSummary.rows.length > 10 && <p className="text-xs text-[#1E3A5F]/50 mt-2">Showing the first 10 of {custSummary.rows.length}.</p>}
        </div>
      )}

      <FilePick label="3. Invoice items file (optional, has each item on each invoice)" onParsed={p => onItems(p)} />
      {items && <Mapper fields={ITEM_FIELDS} headers={items.headers} map={itemMap} setMap={setItemMap} />}

      {summary && (
        <div className="mt-6">
          <div className="grid grid-cols-3 gap-3 mb-4 text-sm">
            <div className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white"><div className="text-xs text-[#1E3A5F]/60">Invoices</div><div className="font-semibold text-[#1E3A5F]">{summary.orders.length}</div></div>
            <div className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white"><div className="text-xs text-[#1E3A5F]/60">Customers</div><div className="font-semibold text-[#1E3A5F]">{summary.customers}</div></div>
            <div className="border border-[#1E3A5F]/10 rounded-lg px-3 py-2 bg-white"><div className="text-xs text-[#1E3A5F]/60">Total of all invoices</div><div className="font-semibold text-[#1E3A5F]">${summary.sum.toFixed(2)}</div></div>
          </div>
          {summary.warnings.length > 0 && (
            <ul className="mb-4 text-sm text-ember list-disc pl-5">{summary.warnings.map(w => <li key={w}>{w}</li>)}</ul>
          )}
          <div className="border border-[#1E3A5F]/10 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#1E3A5F] text-white text-xs uppercase tracking-wide">
                <th className="text-left px-3 py-2">Invoice</th><th className="text-left px-3 py-2">Customer</th><th className="text-left px-3 py-2">Date</th>
                <th className="text-right px-3 py-2">Total</th><th className="text-left px-3 py-2">Items</th>
              </tr></thead>
              <tbody>
                {summary.orders.slice(0, 15).map((o, i) => (
                  <tr key={i} className="border-t border-[#1E3A5F]/10 align-top">
                    <td className="px-3 py-2">{o.number || "—"}</td>
                    <td className="px-3 py-2">{o.customer || "—"}</td>
                    <td className="px-3 py-2">{o.date || "—"}</td>
                    <td className="px-3 py-2 text-right">{o.total != null ? `$${o.total.toFixed(2)}` : "—"}</td>
                    <td className="px-3 py-2 text-xs text-[#1E3A5F]/70">{o.items.length ? o.items.map(it => `${it.qty} × ${it.name}`).join(", ") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {summary.orders.length > 15 && <p className="text-xs text-[#1E3A5F]/50 mt-2">Showing the first 15 of {summary.orders.length}.</p>}
        </div>
      )}
    </div>
  );
}
