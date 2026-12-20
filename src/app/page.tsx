import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_SITE_CONTENT, SiteContent, PRODUCT_ORDER } from "@/lib/siteContent";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import GuestChatWidget from "@/components/GuestChatWidget";
import ProductCard from "@/components/ProductCard";
import TrackedLink from "@/components/TrackedLink";
import HeroCarousel from "@/components/HeroCarousel";
import OurWorkSection from "@/components/OurWorkSection";
import PublicReviewsSection from "@/components/PublicReviewsSection";
import FaqAccordion from "@/components/FaqAccordion";
import AskQuestionForm from "@/components/AskQuestionForm";
import Link from "next/link";
import { getPlanterSizes, formatPrice } from "@/lib/planterSizes";

export const metadata: Metadata = {
  title: "Cedar Planter Boxes & Custom Cornhole Boards",
  description:
    "Shop handmade cedar planter boxes and custom cornhole boards, signs and cutting boards made to order in Lawrence, Michigan. Serving Southwest Michigan.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Cedar Planter Boxes & Custom Cornhole Boards | Sunrise Wood Creations",
    description:
      "Handmade cedar planters, custom cornhole boards and personalized wood pieces, built to order in Lawrence, Michigan.",
    url: "/",
    type: "website"
  }
};

export default async function HomePage() {
  const supabase = createClient();

  const { data: settingsRow } = await supabase.from("site_settings").select("data").eq("id", 1).single();
  const savedContent = (settingsRow?.data as Partial<SiteContent>) || {};
  const content: SiteContent = {
    ...DEFAULT_SITE_CONTENT,
    ...savedContent,
    hero: { ...DEFAULT_SITE_CONTENT.hero, ...savedContent.hero },
    contact: { ...DEFAULT_SITE_CONTENT.contact, ...savedContent.contact },
    howItWorks: { ...DEFAULT_SITE_CONTENT.howItWorks, ...savedContent.howItWorks },
    whyUs: { ...DEFAULT_SITE_CONTENT.whyUs, ...savedContent.whyUs },
    customCta: { ...DEFAULT_SITE_CONTENT.customCta, ...savedContent.customCta }
  };
  const visibleProducts = PRODUCT_ORDER
    .map(key => ({ slug: key, ...DEFAULT_SITE_CONTENT.products[key], ...content.products?.[key] }))
    .filter(p => p.enabled);

  const planterSizes = await getPlanterSizes();
  const planterFrom = planterSizes.length ? Math.min(...planterSizes.map(z => z.priceCents)) : null;

  const { data: galleryPhotos } = await supabase.from("gallery_photos").select("*").order("sort_order", { ascending: true });

  const { data: approvedReviews } = await supabase.from("product_reviews").select("*").eq("status", "approved").order("created_at", { ascending: false });
  const reviewList = approvedReviews || [];
  const reviewItemIds = [...new Set(reviewList.map((r: any) => r.order_item_id).filter(Boolean))];
  const reviewCustomerIds = [...new Set(reviewList.map((r: any) => r.customer_id).filter(Boolean))];
  const { data: reviewOrderItems } = reviewItemIds.length > 0
    ? await supabase.from("order_items").select("id, title").in("id", reviewItemIds)
    : { data: [] as any[] };
  const { data: reviewCustomers } = reviewCustomerIds.length > 0
    ? await supabase.from("profiles").select("id, full_name").in("id", reviewCustomerIds)
    : { data: [] as any[] };
  const reviewItemTitleById: Record<string, string> = {};
  (reviewOrderItems || []).forEach((i: any) => { reviewItemTitleById[i.id] = i.title; });
  const reviewCustomerNameById: Record<string, string> = {};
  (reviewCustomers || []).forEach((c: any) => { reviewCustomerNameById[c.id] = c.full_name; });
  const publicReviews = reviewList.map((r: any) => ({
    id: r.id,
    rating: r.rating,
    review_text: r.review_text,
    isFacebook: r.source === "facebook",
    dateIso: r.created_at,
    productTitle: r.source === "facebook" ? (r.product_label || "") : (reviewItemTitleById[r.order_item_id] || "a custom piece"),
    customerFirstName: (r.source === "facebook" ? (r.reviewer_name || "A customer") : (reviewCustomerNameById[r.customer_id] || "A customer")).split(" ")[0]
  }));

  const { data: publicFaqRows } = await supabase
    .from("faq_questions")
    .select("id, question, answer, category")
    .eq("status", "answered")
    .eq("is_public", true)
    .eq("show_on_homepage", true)
    .order("category", { ascending: true })
    .order("sort_order", { ascending: true })
    .limit(6);

  return (
    <div>
      <SiteHeader />
      <main id="main-content">

      <section className="text-center px-6 pt-8 pb-2 sm:pt-12 md:pt-14 bg-gradient-to-b from-sawdust to-cream">
        <div className="mb-8 sm:mb-10">
          <HeroCarousel slides={content.hero.carouselSlides} label="Featured Sunrise Wood Creations projects" />
        </div>
        <h1 className="font-display text-3xl sm:text-4xl md:text-5xl text-walnut font-semibold mb-3 sm:mb-4 whitespace-pre-line">
          {content.hero.heading}
        </h1>
        <p className="text-walnut/70 max-w-lg mx-auto mb-7 text-[15px] sm:text-base">
          {content.hero.subheading}
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-xs sm:max-w-none mx-auto">
          <TrackedLink
            href="/request-quote"
            className="w-full sm:w-auto inline-block bg-accent text-white px-7 py-3.5 rounded-md font-semibold hover:opacity-90 transition-opacity"
            eventName="request_quote_click"
            eventParams={{ location: "hero" }}
          >
            {content.hero.ctaText}
          </TrackedLink>
          <TrackedLink
            href="#gallery"
            className="w-full sm:w-auto inline-block border border-walnut text-walnut px-7 py-3.5 rounded-md font-semibold hover:bg-walnut/5 transition-colors"
            eventName="view_work_click"
          >
            {content.hero.secondaryCtaText}
          </TrackedLink>
        </div>
        <p className="text-[13px] text-walnut/70 mt-5 pb-8 sm:pb-12">
          <span className="whitespace-nowrap">Handmade in Michigan • Built to order</span>
          <br className="sm:hidden" />
          <span className="hidden sm:inline"> • </span>
          <span className="whitespace-nowrap">Local pickup in Lawrence, MI</span>
        </p>
      </section>

      <section id="products" className="max-w-5xl mx-auto px-6 py-10 sm:py-14 md:py-20 scroll-mt-20">
        <h2 className="font-display text-2xl md:text-3xl text-walnut text-center mb-2">What we build</h2>
        <p className="text-center text-walnut/70 mb-8 sm:mb-10">Every piece is made to order.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleProducts.map(p => (
            <ProductCard
              key={p.slug}
              slug={p.slug}
              name={p.name}
              shortDesc={p.shortDesc}
              imageUrl={p.images?.[0]?.src ?? null}
              featured={p.slug === "planter-boxes"}
            />
          ))}
        </div>
      </section>

      {visibleProducts.some(p => p.slug === "planter-boxes") && (
        <section className="max-w-4xl mx-auto px-6 pb-10 sm:pb-14 text-center">
          <h2 className="font-display text-2xl md:text-3xl text-walnut mb-2">Handmade Cedar Planter Boxes</h2>
          <p className="text-walnut/70 mb-4">
            Built by hand in Lawrence, Michigan for porches, patios, decks and gardens across Southwest Michigan, including Kalamazoo, Paw Paw and South Haven.
            {planterFrom ? ` Standard sizes from ${formatPrice(planterFrom)}, or ask for a custom size.` : " Standard and custom sizes."}
          </p>
          <Link href="/products/planter-boxes" className="inline-block text-accent font-semibold hover:underline">
            See sizes and prices →
          </Link>
        </section>
      )}

      <section id="about" className="bg-sawdust/60 px-6 py-10 sm:py-14 md:py-20 scroll-mt-20">
        <div className="max-w-4xl mx-auto">
          <h2 className="font-display text-2xl md:text-3xl text-walnut text-center mb-8 sm:mb-10">{content.whyUs.heading}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 md:gap-8">
            {content.whyUs.items.map(item => (
              <div key={item.title} className="flex gap-3">
                <span className="flex-shrink-0 w-2 h-2 rounded-full bg-accent mt-2.5" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-lg text-walnut mb-1">{item.title}</h3>
                  <p className="text-sm text-walnut/70">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <OurWorkSection photos={galleryPhotos || []} />

      <section className="max-w-4xl mx-auto px-6 py-10 sm:py-14 md:py-20 border-t border-walnut/10">
        <h2 className="font-display text-2xl md:text-3xl text-walnut text-center mb-8 sm:mb-10">{content.howItWorks.heading}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {content.howItWorks.steps.map((step, i) => (
            <div key={step.title} className="text-center">
              <div className="w-10 h-10 rounded-full bg-accent text-white font-display text-lg flex items-center justify-center mx-auto mb-3">
                {i + 1}
              </div>
              <h3 className="font-display text-lg text-walnut mb-1">{step.title}</h3>
              <p className="text-sm text-walnut/70">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      <PublicReviewsSection reviews={publicReviews} />

      <section id="faq" className="px-6 py-10 sm:py-14 md:py-20 scroll-mt-20">
        <h2 className="font-display text-2xl md:text-3xl text-walnut text-center mb-2">Frequently Asked Questions</h2>
        <p className="text-center text-walnut/70 mb-8 sm:mb-10">Common questions about ordering, customization, and pickup.</p>
        <FaqAccordion items={publicFaqRows || []} forceFlat />
        <AskQuestionForm />
      </section>

      <section className="px-6 py-10 sm:py-14 md:py-20 text-center bg-walnut">
        <h2 className="font-display text-2xl md:text-3xl text-cream mb-3">{content.customCta.heading}</h2>
        <p className="text-cream/70 max-w-md mx-auto mb-7">{content.customCta.subheading}</p>
        <TrackedLink
          href="/request-quote"
          className="inline-block bg-accent text-white px-7 py-3.5 rounded-md font-semibold hover:opacity-90 transition-opacity"
          eventName="request_quote_click"
          eventParams={{ location: "bottom_cta" }}
        >
          {content.customCta.ctaText}
        </TrackedLink>
      </section>

      </main>
      <SiteFooter />
      <GuestChatWidget />
    </div>
  );
}
