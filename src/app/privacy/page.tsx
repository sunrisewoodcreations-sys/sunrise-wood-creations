import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>Sunrise Wood Creations (&ldquo;we,&rdquo; &ldquo;us&rdquo;) is a small woodworking shop in Lawrence, Michigan. This page explains what information we collect through sunrisewoodcreations.com, why, and the choices you have.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Information you give us:</strong> your name, email, phone number, delivery address, order details, reference photos, quote requests, and messages you send through the site or chat.</li>
        <li><strong>Account information:</strong> if you create an account, your login email and the notification choices you pick.</li>
        <li><strong>Approximate location:</strong> when you send a quote request or chat message we save the town and state your internet connection appears to be in. We do not save your IP address or use GPS.</li>
        <li><strong>Website usage:</strong> we use Google Analytics to count visits and see which pages are used. It uses cookies and collects things like your device type, browser and the pages you view. If you are in the EU, UK or Switzerland, analytics only runs if you accept it.</li>
        <li><strong>Text message details:</strong> if you opt in to texts, your phone number, the date you agreed, and how you agreed.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To make, quote, deliver and support your orders.</li>
        <li>To email you order updates, invoices, proofs and replies to your messages.</li>
        <li>To send promotions or coupons by email, but only with an easy unsubscribe link in every one, and by text only if you have agreed.</li>
        <li>To keep our records, taxes and reports accurate.</li>
        <li>To understand how the site is used and improve it.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>We do not sell your personal information, and we do not share your phone number or text-message opt-in with anyone for their marketing. We use trusted service providers that handle data only to run our business: our website host (Vercel), our database and file storage (Supabase), our email sender (Resend), Google (analytics and address suggestions), and, if we turn on texting, our text-message provider. We may also share information if the law requires it.</p>

      <h2>Cookies</h2>
      <p>The site uses cookies that keep you signed in and, where allowed, Google Analytics cookies. You can block or delete cookies in your browser settings; signing in will not work without the sign-in cookies.</p>

      <h2>Your choices</h2>
      <ul>
        <li><strong>Marketing email:</strong> click &ldquo;Unsubscribe&rdquo; at the bottom of any promotional email. You will still get emails about orders you place.</li>
        <li><strong>Texts:</strong> reply STOP to any text at any time, or tell us and we will remove you.</li>
        <li><strong>Your information:</strong> you can ask to see, correct or delete the personal information we hold about you. Email us and we will respond within 45 days. Michigan, California and some other states give you specific rights over your data, and we honor those requests for everyone.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>We keep order and invoice records as long as needed for taxes and bookkeeping (generally seven years). Marketing preferences are kept so we can honor your opt-out.</p>

      <h2>Security and children</h2>
      <p>We use reputable providers and take reasonable steps to protect your information, but no website can be perfectly secure. The site is not meant for children under 13 and we do not knowingly collect their information.</p>

      <h2>Changes</h2>
      <p>If we change this policy we will update the date above.</p>

      <h2>Contact us</h2>
      <p>Sunrise Wood Creations, Lawrence, Michigan<br />Phone: <a href="tel:2697621460">(269) 762-1460</a><br />Email: <a href="mailto:sunrisewoodcreations@gmail.com">sunrisewoodcreations@gmail.com</a></p>
    </LegalPage>
  );
}
