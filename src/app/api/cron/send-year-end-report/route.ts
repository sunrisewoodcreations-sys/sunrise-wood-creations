import { NextRequest, NextResponse } from "next/server";
import { generateAndSendYearEnd } from "@/lib/yearEndReport";

// Vercel Cron runs this each day January 1-7 (see vercel.json). It sends last year's year-end report once
// (it remembers the year it sent), so if one day is missed the next day still sends it.
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  const easternYear = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(new Date()));
  try {
    return NextResponse.json(await generateAndSendYearEnd(easternYear - 1));
  } catch (err: any) {
    console.error("Year-end report failed:", err);
    return NextResponse.json({ sent: false, error: err.message }, { status: 500 });
  }
}
