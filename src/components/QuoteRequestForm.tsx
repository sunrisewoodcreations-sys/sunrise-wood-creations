"use client";

import { useState, useId } from "react";

const PRODUCT_TYPES = [
  { value: "", label: "Not sure yet" },
  { value: "cornhole", label: "Cornhole boards" },
  { value: "sign", label: "Wooden sign" },
  { value: "planter", label: "Planter box" },
  { value: "cutting_board", label: "Cutting board" },
  { value: "other", label: "Something else" }
];

const TIMELINES = ["ASAP", "2 weeks", "3 weeks", "4+ weeks", "Not sure"];
const CUSTOM_SIZE = "custom";
const FIXED_WOOD: Record<string, string> = { cornhole: "Baltic birch", planter: "Cedar" };

export type QuotePlanterSize = { key: string; label: string; priceLabel: string };

export default function QuoteRequestForm({
  initialProductType = "",
  initialSize = "",
  planterSizes = []
}: {
  initialProductType?: string;
  initialSize?: string;
  planterSizes?: QuotePlanterSize[];
}) {
  const uid = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [productType, setProductType] = useState(initialProductType);
  const [dimensions, setDimensions] = useState("");
  const [planterSize, setPlanterSize] = useState(
    initialProductType === "planter" && planterSizes.some(z => z.key === initialSize) ? initialSize : ""
  );
  const [woodType, setWoodType] = useState("");
  const [budget, setBudget] = useState("");
  const [timeline, setTimeline] = useState("Not sure");
  const [description, setDescription] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const isPlanter = productType === "planter";
  const isCornhole = productType === "cornhole";
  const fixedWood = FIXED_WOOD[productType];
  // A standard planter size is enough to quote, so the description is
  // optional there; everything else still needs one.
  const descriptionRequired = !(isPlanter && planterSize && planterSize !== CUSTOM_SIZE);

  async function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/quote-requests/photo", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.url) setPhotoUrl(body.url);
      else setPhotoError(body.error || "Couldn't upload that photo.");
    } catch {
      setPhotoError("Couldn't upload that photo. Check your connection and try again.");
    } finally {
      setPhotoBusy(false);
      e.target.value = "";
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    // If the connection drops, fetch itself throws. Without this, the
    // button stayed on "Sending..." (disabled) forever with no message.
    try {
      const res = await fetch("/api/quote-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone, smsOptIn: smsOptIn && !!phone.trim(), productType, dimensions, planterSize: isPlanter ? planterSize : "", woodType, budget, timeline, description, referencePhotoUrl: photoUrl })
      });

      if (res.ok) {
        setDone(true);
      } else {
        const body = await res.json().catch(() => ({}));
        setError(body.error || "Something went wrong. Try again in a moment.");
      }
    } catch {
      setError("Couldn't reach us. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="bg-white border border-walnut/10 rounded-xl p-8 text-center">
        <h2 className="font-display text-xl text-walnut mb-2">Thanks, {name.split(" ")[0]}!</h2>
        <p className="text-walnut/70">We got your request and will email you back soon at {email}.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-walnut/10 rounded-xl p-6 space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor={`${uid}-name`} className="block text-xs font-semibold text-walnut mb-1">Your name</label>
          <input id={`${uid}-name`} required value={name} onChange={e => setName(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor={`${uid}-email`} className="block text-xs font-semibold text-walnut mb-1">Email</label>
          <input id={`${uid}-email`} required type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor={`${uid}-phone`} className="block text-xs font-semibold text-walnut mb-1">Phone (optional)</label>
          <input id={`${uid}-phone`} value={phone} onChange={e => setPhone(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
          {phone.trim() && (
            <label className="flex items-start gap-2 mt-2 text-xs text-walnut/70">
              <input type="checkbox" className="w-auto mt-0.5" checked={smsOptIn} onChange={e => setSmsOptIn(e.target.checked)} />
              <span>Yes, text me promotions from Sunrise Wood Creations at this number. Optional, not required to order. Message frequency varies. Message and data rates may apply. Reply STOP to cancel, HELP for help. See our <a href="/sms-terms" className="underline">Text Messaging Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.</span>
            </label>
          )}
        </div>
        <div>
          <label htmlFor={`${uid}-type`} className="block text-xs font-semibold text-walnut mb-1">What are you thinking?</label>
          <select id={`${uid}-type`} value={productType} onChange={e => setProductType(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm">
            {PRODUCT_TYPES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        {isPlanter ? (
          <div>
            <label htmlFor={`${uid}-size`} className="block text-xs font-semibold text-walnut mb-1">Size (L × W × H, inches)</label>
            <select id={`${uid}-size`} value={planterSize} onChange={e => setPlanterSize(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm">
              <option value="">Choose a size</option>
              {planterSizes.map(z => <option key={z.key} value={z.key}>{z.label}{z.priceLabel ? ` — ${z.priceLabel}` : ""}</option>)}
              <option value={CUSTOM_SIZE}>Custom size (describe below)</option>
            </select>
          </div>
        ) : !isCornhole ? (
          <div>
            <label htmlFor={`${uid}-size`} className="block text-xs font-semibold text-walnut mb-1">Size, if you know it</label>
            <input id={`${uid}-size`} value={dimensions} onChange={e => setDimensions(e.target.value)} placeholder={`e.g. 24"x48"`} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
          </div>
        ) : null}
        <div>
          <label htmlFor={`${uid}-wood`} className="block text-xs font-semibold text-walnut mb-1">Wood type</label>
          {fixedWood ? (
            <div id={`${uid}-wood`} className="w-full border border-walnut/10 bg-cream rounded-md px-3 py-2 text-sm text-walnut">{fixedWood}</div>
          ) : (
            <input id={`${uid}-wood`} value={woodType} onChange={e => setWoodType(e.target.value)} placeholder="Cedar, oak, no preference..." className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
          )}
        </div>
        {!isPlanter && (
          <div>
            <label htmlFor={`${uid}-budget`} className="block text-xs font-semibold text-walnut mb-1">Budget range</label>
            <input id={`${uid}-budget`} value={budget} onChange={e => setBudget(e.target.value)} placeholder="$100-150" className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm" />
          </div>
        )}
        <div>
          <label htmlFor={`${uid}-timeline`} className="block text-xs font-semibold text-walnut mb-1">When do you need it?</label>
          <select id={`${uid}-timeline`} value={timeline} onChange={e => setTimeline(e.target.value)} className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm">
            {TIMELINES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${uid}-details`} className="block text-xs font-semibold text-walnut mb-1">{descriptionRequired ? "Tell us what you're picturing" : "Anything else we should know? (optional)"}</label>
        <textarea id={`${uid}-details`}
          required={descriptionRequired}
          value={description}
          onChange={e => setDescription(e.target.value)}
          rows={4}
          placeholder="Describe the design, colors, occasion, anything that helps us understand what you want..."
          className="w-full border border-walnut/15 rounded-md px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor={`${uid}-photo`} className="block text-xs font-semibold text-walnut mb-1">Reference photo or logo (optional)</label>
        <input id={`${uid}-photo`} type="file" accept="image/*" onChange={handlePhoto} disabled={photoBusy} className="block w-full text-sm text-walnut/80" />
        {photoBusy && <p className="text-xs text-walnut/70 mt-1">Uploading...</p>}
        {photoError && <p role="alert" className="text-xs text-red-700 mt-1">{photoError}</p>}
        {photoUrl && (
          <div className="mt-2 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl} alt="Your reference photo" className="h-16 w-16 object-cover rounded-md border border-walnut/15" />
            <button type="button" onClick={() => setPhotoUrl("")} className="text-xs font-semibold text-accent hover:underline">Remove</button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      <button
        type="submit"
        disabled={loading || photoBusy}
        className="bg-accent text-white px-6 py-3 rounded-md text-sm font-semibold disabled:opacity-60"
      >
        {loading ? "Sending..." : "Request a quote"}
      </button>
    </form>
  );
}
