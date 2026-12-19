"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GoogleAnalytics } from "@next/third-parties/google";

const KEY = "swc_cookie_consent";

// Google Analytics only loads when it's allowed: always, for visitors where the law doesn't
// require opt-in (we still link our privacy policy in the footer), and only after "Accept" for
// visitors in the EU/UK/Switzerland, who get a banner with equal Accept / Decline buttons.
export default function AnalyticsConsent({ gaId, required }: { gaId?: string; required: boolean }) {
  const [choice, setChoice] = useState<"accepted" | "declined" | null | "loading">("loading");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      setChoice(saved === "accepted" || saved === "declined" ? saved : null);
    } catch { setChoice(null); }
  }, []);

  function save(value: "accepted" | "declined") {
    try { window.localStorage.setItem(KEY, value); } catch {}
    setChoice(value);
  }

  const allowed = !!gaId && (required ? choice === "accepted" : true);
  const showBanner = required && choice === null;

  return (
    <>
      {allowed && gaId && <GoogleAnalytics gaId={gaId} />}
      {showBanner && (
        <div role="dialog" aria-label="Cookie preferences" className="fixed bottom-0 inset-x-0 z-50 bg-bark text-cream p-4 shadow-lg">
          <div className="max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3">
            <p className="text-sm flex-1">
              We use cookies to see how the site is used (Google Analytics). They only run if you accept.{" "}
              <Link href="/privacy" className="underline">Privacy Policy</Link>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => save("declined")} className="px-4 py-2 rounded-md border border-cream/60 text-sm">Decline</button>
              <button type="button" onClick={() => save("accepted")} className="px-4 py-2 rounded-md bg-accent text-white text-sm font-semibold">Accept</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
