"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function UndoBuiltPieceButton({ id }: { id: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    setLoading(true);
    setError("");
    const res = await fetch(`/api/pickets/built-units/${id}`, { method: "DELETE" });
    setLoading(false);
    if (res.ok) router.refresh();
    else { const b = await res.json().catch(() => ({})); setError(b.error || "Couldn't remove."); setConfirming(false); }
  }

  if (confirming) {
    return (
      <span className="whitespace-nowrap text-xs">
        <button onClick={go} disabled={loading} className="font-semibold text-ember hover:underline mr-2">{loading ? "..." : "Confirm"}</button>
        <button onClick={() => setConfirming(false)} className="text-[#1E3A5F]/60 hover:underline">Cancel</button>
      </span>
    );
  }
  return (
    <>
      <button onClick={() => setConfirming(true)} className="text-xs font-semibold text-ember hover:underline whitespace-nowrap" title="Puts its pickets back on the pallet">Remove</button>
      {error && <div className="text-ember text-xs">{error}</div>}
    </>
  );
}
