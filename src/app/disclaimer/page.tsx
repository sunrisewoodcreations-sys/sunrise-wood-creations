import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Disclaimer", alternates: { canonical: "/disclaimer" } };

export default function DisclaimerPage() {
  return (
    <LegalPage title="Disclaimer">
      <h2>Results and product photos</h2>
      <p>Photos of our work show examples of finished pieces. Because every piece is handmade from natural wood, yours will not look exactly the same. Colors can also look different on different screens. Durability and how long a piece lasts depend on how it is used, stored and cared for, and we make no promise about a specific result or lifespan.</p>

      <h2>Customer reviews and testimonials</h2>
      <p>Reviews shown on this site are real opinions from customers about their own experiences. They are not a promise or guarantee that you will have the same experience. We do not pay for reviews, and a customer may have received a free or discounted item only if it is clearly stated in the review.</p>

      <h2>Sizes, weights and measurements</h2>
      <p>Dimensions are approximate and can vary slightly because of the handmade process and natural wood.</p>

      <h2>Not professional advice</h2>
      <p>Care and plant tips on this site are general suggestions, not professional or horticultural advice.</p>

      <p>See also our <a href="/terms">Terms of Service</a> and <a href="/refund-policy">Refund Policy</a>.</p>
    </LegalPage>
  );
}
