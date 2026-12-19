import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Refund Policy", alternates: { canonical: "/refund-policy" } };

export default function RefundPolicyPage() {
  return (
    <LegalPage title="Refund Policy">
      <p>Every piece we make is built by hand, to order, for you. Because of that:</p>

      <h2>All sales are final</h2>
      <p>We do not offer refunds or returns on custom or made-to-order items, including deposits, once an order is confirmed. This includes changes of mind and wrong size or color choices that match what you approved on your quote or proof.</p>

      <h2>If something is wrong, we will make it right</h2>
      <p>If your item arrives defective, damaged, or does not match what you ordered and approved, tell us within <strong>7 days</strong> of pickup or delivery. Send photos and a short description by email or phone. We will repair or replace the item at no charge. If we are unable to fix it, we will talk with you about a fair solution.</p>

      <h2>What is not a defect</h2>
      <ul>
        <li>Natural wood variation in grain, color, knots and small checks.</li>
        <li>Weathering, fading, or movement caused by outdoor use or lack of care.</li>
        <li>Damage after pickup or delivery from accidents, misuse or modification.</li>
      </ul>

      <h2>Cancelling an order</h2>
      <p>Please contact us right away if you need to cancel. Because materials are purchased and cut specifically for your order, cancellations are handled case by case and deposits are not refundable once work has begun.</p>

      <h2>Contact</h2>
      <p>Call <a href="tel:2697621460">(269) 762-1460</a> or email <a href="mailto:sunrisewoodcreations@gmail.com">sunrisewoodcreations@gmail.com</a>.</p>
    </LegalPage>
  );
}
