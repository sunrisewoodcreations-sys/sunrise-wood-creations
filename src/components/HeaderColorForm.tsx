"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DEFAULT_HEADER_COLOR, headerTextColor } from "@/lib/headerColor";

const PRESETS = [
  { name: "Deep navy", hex: "#1B2A3F" },
  { name: "Forest green", hex: "#2A4A33" },
  { name: "Burgundy", hex: "#5E2A2A" },
  { name: "Charcoal", hex: "#2E2E33" },
  { name: "Muted gold", hex: "#A8864A" },
  { name: "Sand", hex: "#D9CFBE" },
  { name: "Walnut", hex: "#5A3E2B" },
  { name: "Teal", hex: "#235A61" }
];

export default function HeaderColorForm({ initialColor }: { initialColor: string }) {
  const router = useRouter();
  const [color, setColor] = useState(initialColor);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const fg = headerTextColor(color);

  async function save(value: string) {
    setSaving(true);
    setMessage("");
    const res = await fetch("/api/site-appearance", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headerColor: value })
    });
    setSaving(false);
    if (res.ok) { setMessage("Saved. Refresh the main page to see it."); router.refresh(); }
    else setMessage((await res.json().catch(() => null))?.error || "Couldn't save. Try again.");
  }

  return (
    <div className="max-w-xl">
      <div className="rounded-lg overflow-hidden border border-[#1E3A5F]/15 mb-5">
        <div className="flex items-center justify-between px-4 py-3 border-b border-black/20" style={{ backgroundColor: color, color: fg }}>
          <span className="font-display text-base">Sunrise Wood Creations</span>
          <span className="text-sm opacity-90">Home · Products · Gallery · Contact</span>
        </div>
        <div className="px-4 py-6 text-sm text-[#1E3A5F]/50 bg-white">Preview of the top of your main page</div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {PRESETS.map(p => (
          <button
            key={p.hex}
            type="button"
            onClick={() => setColor(p.hex)}
            title={p.name}
            aria-label={p.name}
            className={`w-10 h-10 rounded-full border-2 ${color.toUpperCase() === p.hex ? "border-[#1E3A5F]" : "border-[#1E3A5F]/20"}`}
            style={{ backgroundColor: p.hex }}
          />
        ))}
      </div>

      <label className="flex items-center gap-3 mb-5 text-sm text-[#1E3A5F]">
        Or pick any color:
        <input type="color" value={color} onChange={e => setColor(e.target.value.toUpperCase())} className="w-14 h-10 p-0 border border-[#1E3A5F]/20 rounded" />
        <span className="font-mono text-xs text-[#1E3A5F]/60">{color}</span>
      </label>

      <div className="flex gap-2 items-center">
        <button onClick={() => save(color)} disabled={saving} className="bg-[#1E3A5F] text-white px-5 py-2 rounded-md text-sm font-semibold disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <button onClick={() => { setColor(DEFAULT_HEADER_COLOR); save(DEFAULT_HEADER_COLOR); }} disabled={saving} className="text-sm text-[#1E3A5F]/70 px-3 py-2">
          Reset to deep navy
        </button>
        {message && <span className="text-sm text-[#1E3A5F]/70">{message}</span>}
      </div>
    </div>
  );
}
