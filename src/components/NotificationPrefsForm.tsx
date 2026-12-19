"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function NotificationPrefsForm({
  initialOrderUpdates,
  initialInvoices,
  initialProofs,
  initialMessages,
  initialMarketingEmails,
  initialSmsOptIn,
  phone
}: {
  initialOrderUpdates: boolean;
  initialInvoices: boolean;
  initialProofs: boolean;
  initialMessages: boolean;
  initialMarketingEmails: boolean;
  initialSmsOptIn: boolean;
  phone: string;
}) {
  const router = useRouter();
  const [orderUpdates, setOrderUpdates] = useState(initialOrderUpdates);
  const [invoices, setInvoices] = useState(initialInvoices);
  const [proofs, setProofs] = useState(initialProofs);
  const [messages, setMessages] = useState(initialMessages);
  const [marketingEmails, setMarketingEmails] = useState(initialMarketingEmails);
  const [smsOptIn, setSmsOptIn] = useState(initialSmsOptIn);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSaved(false);

    const res = await fetch("/api/account/notification-prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        notifyOrderUpdates: orderUpdates,
        notifyInvoices: invoices,
        notifyProofs: proofs,
        notifyMessages: messages,
        marketingEmails,
        smsOptIn
      })
    });

    setLoading(false);
    if (res.ok) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSave} className="bg-white border border-walnut/10 rounded-xl p-6 space-y-3 max-w-md">
      <h2 className="font-display text-lg text-walnut mb-1">Email preferences</h2>
      <p className="text-sm text-walnut/60 mb-3">Choose which emails you'd like to receive from us.</p>

      <label className="flex items-center gap-2 text-sm text-walnut/80">
        <input type="checkbox" className="w-auto" checked={orderUpdates} onChange={e => setOrderUpdates(e.target.checked)} />
        Order status updates
      </label>
      <label className="flex items-center gap-2 text-sm text-walnut/80">
        <input type="checkbox" className="w-auto" checked={invoices} onChange={e => setInvoices(e.target.checked)} />
        Invoices
      </label>
      <label className="flex items-center gap-2 text-sm text-walnut/80">
        <input type="checkbox" className="w-auto" checked={proofs} onChange={e => setProofs(e.target.checked)} />
        Design proofs ready for review
      </label>
      {!proofs && (
        <p className="text-xs text-ember">
          Heads up: for cornhole orders, this is how you approve or request changes on your design — turning it off means we'd need to reach you another way.
        </p>
      )}
      <label className="flex items-center gap-2 text-sm text-walnut/80">
        <input type="checkbox" className="w-auto" checked={messages} onChange={e => setMessages(e.target.checked)} />
        New messages from the shop
      </label>

      <label className="flex items-center gap-2 text-sm text-walnut/80">
        <input type="checkbox" className="w-auto" checked={marketingEmails} onChange={e => setMarketingEmails(e.target.checked)} />
        Promotional emails (coupons and news)
      </label>

      <div className="pt-2 border-t border-walnut/10">
        <label className="flex items-start gap-2 text-sm text-walnut/80">
          <input type="checkbox" className="w-auto mt-1" checked={smsOptIn} onChange={e => setSmsOptIn(e.target.checked)} disabled={!phone} />
          <span>
            Yes, text me promotions from Sunrise Wood Creations{phone ? ` at ${phone}` : ""}. Message frequency varies. Message and data rates may apply. Reply STOP to cancel, HELP for help. Consent is not a condition of any purchase. See our <a href="/sms-terms" className="underline">Text Messaging Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
          </span>
        </label>
        {!phone && <p className="text-xs text-walnut/50 mt-1">Add a phone number to your account to turn this on.</p>}
      </div>

      <button
        type="submit"
        disabled={loading}
        className="bg-walnut text-cream px-5 py-2.5 rounded-md font-semibold text-sm disabled:opacity-60 mt-2"
      >
        {loading ? "Saving..." : "Save preferences"}
      </button>
      {saved && <span className="ml-3 text-sage text-sm font-semibold">Saved</span>}
    </form>
  );
}
