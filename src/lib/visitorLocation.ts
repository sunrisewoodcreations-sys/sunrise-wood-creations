import { NextRequest } from "next/server";

// Approximate town/state from Vercel's request headers (based on the visitor's internet
// connection, so it can be off by a town or two). Returns null when Vercel doesn't send it.
export function getVisitorLocation(req: NextRequest): string | null {
  const dec = (v: string | null) => { if (!v) return ""; try { return decodeURIComponent(v); } catch { return v; } };
  const city = dec(req.headers.get("x-vercel-ip-city"));
  const region = dec(req.headers.get("x-vercel-ip-country-region"));
  const country = dec(req.headers.get("x-vercel-ip-country"));
  const parts = [city, region].filter(Boolean);
  if (country && country !== "US") parts.push(country);
  return parts.length ? parts.join(", ") : null;
}
