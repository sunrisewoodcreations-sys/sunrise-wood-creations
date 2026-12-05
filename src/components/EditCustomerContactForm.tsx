"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AddressInput from "@/components/AddressInput";

export default function EditCustomerContactForm({
  customerId,
  initialFullName,
  initialEmail,
  hasRealEmail,
  initialPhone,
  initialAddress
}: {
  customerId: string;
  initialFullName: string;
  initialEmail: string | null;
  hasRealEmail: boolean;
  initialPhone: string | null;
  initialAddress: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(initialFullName);
  // Placeholder emails are never shown as editable starting content —
  // the field starts blank for those customers instead, so an admin
  // can't accidentally re-save the ugly internal placeholder address
  // back into the database unchanged.
  const [email, setEmail] = useState(hasRealEmail ? (initialEmail || "") : "");
  const [phone, setPhone] = useState(initialPhone || "");
  const [address, setAddress] = useState(initialAddress || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const res = await fetch(`/api/customers/${customerId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName, email, phone, address })
    });
    const body = await res.json().catch(() => ({}));

    setLoading(false);
    if (!res.ok) {
      setError(body.error || "Couldn't save those changes.");
      return;
    }
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    return (
      <div className="text-sm text-[#1E3A5F]/70 space-y-0.5">
        <div>{initialPhone || <span className="text-[#1E3A5F]/40 italic">No phone on file</span>}</div>
        <div>{initialAddress || <span className="text-[#1E3A5F]/40 italic">No address on file</span>}</div>
        {initialAddress && (
          <div className="flex gap-2 pt-1">
            <a href={`https://maps.apple.com/?daddr=${encodeURIComponent(initialAddress)}`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-full bg-[#1E3A5F] text-white text-xs font-semibold">Open in Apple Maps</a>
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(initialAddress)}`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-full bg-[#1E3A5F]/10 text-[#1E3A5F] text-xs font-semibold">Open in Google Maps</a>
          </div>
        )}
        <button onClick={() => setEditing(true)} className="text-xs font-semibold text-ember hover:underline mt-1">
          Edit customer info
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-2 max-w-sm">
      <div>
        <label className="block text-xs font-semibold text-[#1E3A5F] mb-1">Full name</label>
        <input
          required
          value={fullName}
          onChange={e => setFullName(e.target.value)}
          className="w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[#1E3A5F] mb-1">Email</label>
        <input
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder={hasRealEmail ? "" : "No email on file — add one to enable notifications"}
          className="w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm"
        />
        <p className="text-[10px] text-[#1E3A5F]/40 mt-0.5">Leaving this blank keeps their current email unchanged — it will never be removed this way.</p>
      </div>
      <div>
        <label className="block text-xs font-semibold text-[#1E3A5F] mb-1">Phone (optional)</label>
        <input
          type="tel"
          value={phone}
          onChange={e => setPhone(e.target.value)}
          placeholder="(269) 555-0123"
          className="w-full border border-[#1E3A5F]/15 rounded-md px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[#1E3A5F] mb-1">Address (optional)</label>
        <AddressInput value={address} onChange={setAddress} />
      </div>
      {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-2 py-1.5">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={loading}
          className="bg-[#1E3A5F] text-white px-3 py-1.5 rounded-md text-xs font-semibold disabled:opacity-60"
        >
          {loading ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setError("");
            setFullName(initialFullName);
            setEmail(hasRealEmail ? (initialEmail || "") : "");
            setPhone(initialPhone || "");
            setAddress(initialAddress || "");
          }}
          className="text-xs text-[#1E3A5F]/50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
