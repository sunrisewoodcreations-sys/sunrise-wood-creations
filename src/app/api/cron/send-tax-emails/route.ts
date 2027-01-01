import { NextRequest, NextResponse } from "next/server";
import { runDailyTaxEmails } from "@/lib/quarterlyReport";

// Vercel Cron runs this every day (see vercel.json). It sends the report for a quarter that just ended
// (the day after it ends, and up to a week later if a day is missed) and the due-date reminders a week ahead.
// Everything is remembered in tax_email_log, so nothing is sent twice.
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  try {
    return NextResponse.json(await runDailyTaxEmails());
  } catch (err: any) {
    console.error("Tax emails failed:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
