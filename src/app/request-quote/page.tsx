import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import QuoteRequestForm from "@/components/QuoteRequestForm";
import { getPlanterSizes, formatPrice } from "@/lib/planterSizes";
import GuestChatWidget from "@/components/GuestChatWidget";

export const metadata: Metadata = {
  title: "Request a Custom Woodworking Quote",
  description: "Request a custom quote for cedar planters, cornhole boards, wooden signs or cutting boards, handmade to order in Lawrence, Michigan.",
  alternates: { canonical: "/request-quote" },
};

export const dynamic = "force-dynamic";

export default async function RequestQuotePage({ searchParams }: { searchParams: { type?: string; size?: string } }) {
  const sizes = (await getPlanterSizes()).map(z => ({ key: z.key, label: z.label, priceLabel: `${formatPrice(z.priceCents)} (tax incl.)` }));
  return (
    <div>
      <SiteHeader />
      <main id="main-content">
      <section className="max-w-2xl mx-auto px-6 py-16">
        <h1 className="font-display text-3xl text-walnut mb-2">Request a custom quote</h1>
        <p className="text-walnut/70 mb-8">
          Tell us what you're picturing — size, wood type, timeline, anything that helps — and we'll get back to you with pricing.
        </p>
        <QuoteRequestForm initialProductType={searchParams.type} initialSize={searchParams.size} planterSizes={sizes} />
      </section>
      </main>
      <SiteFooter />
      <GuestChatWidget />
    </div>
  );
}
