import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Text Messaging Terms", alternates: { canonical: "/sms-terms" } };

export default function SmsTermsPage() {
  return (
    <LegalPage title="Text Messaging Terms">
      <p>Sunrise Wood Creations may send you text messages if you agree to receive them.</p>

      <h2>What you will get</h2>
      <p>If you check the box to receive texts, you agree to get recurring promotional text messages from Sunrise Wood Creations, such as coupons, new product news and seasonal offers, at the phone number you gave us. We may also text about your orders, such as pickup or delivery times.</p>

      <h2>Consent is not required</h2>
      <p>Agreeing to promotional texts is optional and is not a condition of any purchase.</p>

      <h2>Frequency and cost</h2>
      <p>Message frequency varies and is usually a few per month. Message and data rates may apply.</p>

      <h2>Stop or get help</h2>
      <p>Reply <strong>STOP</strong> at any time to stop receiving texts. Reply <strong>HELP</strong> for help, or call <a href="tel:2697621460">(269) 762-1460</a> or email <a href="mailto:sunrisewoodcreations@gmail.com">sunrisewoodcreations@gmail.com</a>.</p>

      <h2>Your privacy</h2>
      <p>We do not sell or share your phone number or text opt-in with third parties for their marketing. See our <a href="/privacy">Privacy Policy</a>.</p>

      <p>Carriers are not liable for delayed or undelivered messages.</p>
    </LegalPage>
  );
}
