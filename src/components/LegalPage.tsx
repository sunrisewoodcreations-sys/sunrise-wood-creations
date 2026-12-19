import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

export const LEGAL_UPDATED = "December 19, 2026";

// Shared shell for the plain-text policy pages (privacy, terms, refunds, disclaimer, texting).
export default function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <SiteHeader />
      <main id="main-content">
        <article className="max-w-2xl mx-auto px-6 py-16 text-walnut/80 leading-relaxed [&_h2]:font-display [&_h2]:text-xl [&_h2]:text-walnut [&_h2]:mt-8 [&_h2]:mb-2 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3 [&_li]:mb-1 [&_a]:underline [&_a]:text-walnut">
          <h1 className="font-display text-3xl text-walnut mb-1">{title}</h1>
          <p className="text-sm text-walnut/50 mb-8">Last updated {LEGAL_UPDATED}</p>
          {children}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
