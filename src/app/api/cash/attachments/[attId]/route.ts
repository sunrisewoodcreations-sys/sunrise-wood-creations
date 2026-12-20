import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin } from "@/lib/cashServer";

// Opens (or, with ?download=1, downloads) an attachment through a short-lived private link.
export async function GET(req: NextRequest, { params }: { params: { attId: string } }) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const { data: att } = await auth.admin.from("cash_attachments").select("storage_path, file_name").eq("id", params.attId).maybeSingle();
  if (!att) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const download = req.nextUrl.searchParams.get("download") === "1";
  const { data, error } = await auth.admin.storage.from("cash-attachments").createSignedUrl(att.storage_path, 120, download ? { download: att.file_name } : undefined);
  if (error || !data) return NextResponse.json({ error: error?.message || "Could not open file" }, { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
