import { createHmac, timingSafeEqual } from "crypto";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://sunrisewoodcreations.com";

function secret() {
  return process.env.UNSUBSCRIBE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "dev-only-secret";
}

export function unsubscribeToken(profileId: string): string {
  return createHmac("sha256", secret()).update(`unsub:${profileId}`).digest("hex").slice(0, 32);
}

export function verifyUnsubscribeToken(profileId: string, token: string): boolean {
  try {
    const a = Buffer.from(unsubscribeToken(profileId));
    const b = Buffer.from(token || "");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}

export function unsubscribeUrl(profileId: string): string {
  return `${SITE_URL}/unsubscribe?c=${encodeURIComponent(profileId)}&t=${unsubscribeToken(profileId)}`;
}

export function oneClickUnsubscribeUrl(profileId: string): string {
  return `${SITE_URL}/api/unsubscribe?c=${encodeURIComponent(profileId)}&t=${unsubscribeToken(profileId)}`;
}
