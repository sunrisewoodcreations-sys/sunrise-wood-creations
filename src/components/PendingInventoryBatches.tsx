"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export type PendingBatch = {
  id: string;
  name: string;
  createdAt: string;
  items: { productId: string; name: string; quantity: number; added?: number; orderId?: string; customerName?: string; orderTitle?: string; pickets?: number; costCents?: number }[];
};

function Batch({ batch }: { batch: PendingBatch }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function send(body: object, key: string) {
    setBusy(key);
    setError("");
    setNote("");
    try {
      const res = await fetch(`/api/cutlist/saved/${batch.id}/inventory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.notified) {
          const who = data.notified.customerName ? `${data.notified.customerName}'s order` : "the oldest waiting order";
          setNote(data.notified.emailed
            ? `Added. ${who} ("${data.notified.title}") was marked ready and they were emailed.`
            : `Added. ${who} ("${data.notified.title}") was marked ready, but the email may not have sent — check that order.`);
        } else if (data.toOrder) {
          setNote("Set aside for that customer's order. It's marked ready and they're emailed once all of its pieces are added.");
        } else {
          setNote("Added to stock. No waiting order needed it.");
        }
        if (data.warning) setError(data.warning);
        router.refresh();
        setBusy("");
        return;
      }
      setError(data.error || "Couldn't do that. Try again.");
    } catch {
      setError("Couldn't do that. Check your connection and try again.");
    }
    setBusy("");
  }

  function dismiss() {
    if (window.confirm("Remove this from the list without adding anything else to inventory?")) send({ action: "dismiss" }, "dismiss");
  }

  return (
    <li className="px-4 py-3">
      <div className="text-sm font-semibold text-walnut">{batch.name}</div>
      <div className="text-xs text-walnut/60 mb-2">Saved {new Date(batch.createdAt).toLocaleDateString()}</div>
      {batch.items.some(i => i.costCents != null) && (
        <div className="text-xs text-walnut mb-2 bg-[#1E3A5F]/5 rounded-md px-2 py-1.5">
          <span className="font-semibold">Cost to make (pickets): ${(batch.items.reduce((a, i) => a + (i.costCents || 0), 0) / 100).toFixed(2)}</span>
          {batch.items.length > 1 && batch.items.map((i, n) => i.costCents != null ? (
            <div key={n} className="text-walnut/70">{i.name}{i.quantity > 1 ? ` × ${i.quantity}` : ""}: ${(i.costCents / 100).toFixed(2)} · {i.pickets} pickets</div>
          ) : null)}
          {batch.items.length === 1 && batch.items[0].pickets != null && <span className="text-walnut/70"> · {batch.items[0].pickets} pickets</span>}
        </div>
      )}
      <ul className="space-y-2 mb-3">
        {batch.items.flatMap((i, itemIndex) =>
          Array.from({ length: i.quantity }, (_, u) => {
            const done = u < (i.added ?? 0);
            // Only the next unfinished unit of each product is clickable, so the
            // count can never jump ahead or be typed in.
            const key = `${itemIndex}-${u}`;
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-walnut">
                  {i.name}{i.quantity > 1 ? ` — #${u + 1} of ${i.quantity}` : ""}
                  {i.orderId ? (
                    <> · for <Link href={`/admin/orders/${i.orderId}`} className="font-semibold underline">{i.customerName || i.orderTitle || "this order"}</Link></>
                  ) : (
                    <span className="text-walnut/60"> · stock (goes to the oldest waiting order)</span>
                  )}
                </span>
                {done ? (
                  <span className="text-sm font-semibold text-sage">✓ Added</span>
                ) : (
                  <button type="button" disabled={!!busy}
                    onClick={() => send({ action: "add", itemIndex }, key)}
                    className="bg-accent text-white px-3 py-1.5 rounded-md text-sm font-semibold disabled:opacity-60">
                    {busy === key ? "Adding..." : "Add to stock"}
                  </button>
                )}
              </li>
            );
          })
        )}
      </ul>
      {note && <p role="status" className="text-xs text-sage font-semibold mb-2">{note}</p>}
      {error && <p role="alert" className="text-xs text-ember mb-2">{error}</p>}
      <button type="button" onClick={dismiss} disabled={!!busy}
        className="border border-walnut/30 text-walnut px-3 py-1.5 rounded-md text-xs disabled:opacity-60">
        Not needed
      </button>
    </li>
  );
}

export default function PendingInventoryBatches({ batches }: { batches: PendingBatch[] }) {
  if (batches.length === 0) return null;
  return (
    <section aria-labelledby="ready-inventory" className="mb-10 sm:mb-8">
      <h2 id="ready-inventory" className="font-display text-lg text-[#1E3A5F] mb-1">Ready to add to inventory ({batches.length})</h2>
      <p className="text-xs text-walnut/60 mb-3">Saved from the Picket Planner. Once the pieces are built, press Add to stock for each piece as it's finished (one at a time). A customer's order is marked ready and emailed once all of its pieces are added. The oldest waiting order for that product is then marked ready and the customer is emailed.</p>
      <ul className="bg-white border-2 border-accent/30 rounded-xl shadow-sm divide-y divide-walnut/10">
        {batches.map(b => <Batch key={b.id} batch={b} />)}
      </ul>
    </section>
  );
}
