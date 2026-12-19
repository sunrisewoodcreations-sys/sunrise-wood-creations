import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>These terms cover your use of sunrisewoodcreations.com and orders placed with Sunrise Wood Creations (&ldquo;we,&rdquo; &ldquo;us&rdquo;) in Lawrence, Michigan. By using the site or placing an order you agree to them.</p>

      <h2>Custom, made-to-order work</h2>
      <p>Everything we sell is handmade to order. Wood is a natural material, so grain, color, knots and small variations are normal and are part of the character of each piece. Photos and samples show the style of our work, not an exact match for your piece.</p>

      <h2>Quotes, prices and deposits</h2>
      <p>Quotes are estimates until you accept them. Prices include Michigan sales tax unless stated otherwise. We may ask for a deposit before we begin. Work starts once your order is confirmed and any deposit is received. Timelines we give are our best estimate, not a guarantee, and can change with materials, weather or workload.</p>

      <h2>Changes and cancellations</h2>
      <p>Tell us as early as possible if you want to change an order. Changes after work has started may change the price or timeline. Please see our <a href="/refund-policy">Refund Policy</a> for cancellations.</p>

      <h2>Pickup and delivery</h2>
      <p>Orders are picked up in Lawrence, Michigan, or delivered where we offer delivery. Please inspect your piece at pickup or delivery and tell us right away about any problem. After you take or receive the item, it is your responsibility to care for it.</p>

      <h2>Care and outdoor use</h2>
      <p>Wood products need care. Outdoor pieces will weather and change color over time unless you maintain them. Cornhole boards, planters and signs are for ordinary household use. Use common sense, and supervise children. We are not responsible for damage or injury from misuse, from exposing a piece to conditions it is not meant for, or from normal wear.</p>

      <h2>Your content</h2>
      <p>If you send us photos, logos, text or designs, you confirm you have the right to use them. You allow us to use them to make your order. We may share photos of finished work on our website and social pages unless you ask us not to.</p>

      <h2>Using the site</h2>
      <p>Please do not misuse the site, try to break into it, or send spam through our forms or chat. We may close accounts that do.</p>

      <h2>Limits of liability</h2>
      <p>The site and our products are provided as described, without any promises beyond those in our <a href="/refund-policy">Refund Policy</a>. To the fullest extent the law allows, our total responsibility for any claim is limited to the amount you paid for the item involved, and we are not liable for indirect or consequential losses. Nothing here limits rights you have under Michigan or federal law that cannot be limited.</p>

      <h2>Texts and emails</h2>
      <p>Our promotional emails always include an unsubscribe link. Text messages are only sent with your permission; see our <a href="/sms-terms">Text Messaging Terms</a>.</p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of the State of Michigan. Any dispute will be handled in the courts of Michigan.</p>

      <h2>Changes and contact</h2>
      <p>We may update these terms and will change the date above when we do. Questions? Call <a href="tel:2697621460">(269) 762-1460</a> or email <a href="mailto:sunrisewoodcreations@gmail.com">sunrisewoodcreations@gmail.com</a>.</p>
    </LegalPage>
  );
}
