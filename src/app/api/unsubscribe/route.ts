import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";

// Used by the "Unsubscribe" button on the confirmation page and by mail apps' one-click
// unsubscribe (RFC 8058), which POST here straight from the email's List-Unsubscribe header.
export async function POST(req: NextRequest) {
  const c = req.nextUrl.searchParams.get("c") || "";
  const t = req.nextUrl.searchParams.get("t") || "";
  if (!c || !verifyUnsubscribeToken(c, t)) return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  const { error } = await createAdminClient().from("profiles")
    .update({ marketing_opt_out: true, marketing_opt_out_at: new Date().toISOString() }).eq("id", c);
  if (error) return NextResponse.json({ error: "Could not unsubscribe" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
