"use client";

import { useState } from "react";

export default function UnsubscribeButton({ c, t }: { c: string; t: string }) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");

  async function go() {
    setState("loading");
    const res = await fetch(`/api/unsubscribe?c=${encodeURIComponent(c)}&t=${encodeURIComponent(t)}`, { method: "POST" });
    setState(res.ok ? "done" : "error");
  }

  if (state === "done") return <p role="status" className="text-walnut">You&rsquo;re unsubscribed. You won&rsquo;t get promotional emails from us. You&rsquo;ll still get emails about orders you place.</p>;
  return (
    <div>
      <button type="button" onClick={go} disabled={state === "loading"} className="bg-accent text-white font-semibold rounded-lg px-6 py-3 disabled:opacity-60">
        {state === "loading" ? "Unsubscribing…" : "Unsubscribe from promotional emails"}
      </button>
      {state === "error" && <p role="alert" className="text-sm text-ember mt-3">Something went wrong. Please email sunrisewoodcreations@gmail.com and we will remove you.</p>}
    </div>
  );
}
