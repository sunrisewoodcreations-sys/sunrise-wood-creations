import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import UnsubscribeButton from "./UnsubscribeButton";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function UnsubscribePage({ searchParams }: { searchParams: { c?: string; t?: string } }) {
  const c = searchParams.c || "", t = searchParams.t || "";
  const valid = !!c && verifyUnsubscribeToken(c, t);
  return (
    <div>
      <SiteHeader />
      <main id="main-content" className="max-w-xl mx-auto px-6 py-20 text-center">
        <h1 className="font-display text-3xl text-walnut mb-4">Unsubscribe</h1>
        {valid ? (
          <>
            <p className="text-walnut/70 mb-6">Click below to stop promotional emails from Sunrise Wood Creations. You&rsquo;ll still receive emails about orders you place.</p>
            <UnsubscribeButton c={c} t={t} />
          </>
        ) : (
          <p className="text-walnut/70">This is a preview, or the link is no longer valid. To stop promotional emails, email <a className="underline" href="mailto:sunrisewoodcreations@gmail.com">sunrisewoodcreations@gmail.com</a> and we&rsquo;ll remove you.</p>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
