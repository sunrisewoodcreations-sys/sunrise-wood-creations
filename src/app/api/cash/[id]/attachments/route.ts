import { NextRequest, NextResponse } from "next/server";
import { requireCashAdmin, audit } from "@/lib/cashServer";

const ALLOWED: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const MAX_BYTES = 20 * 1024 * 1024;

// Attach a receipt / screenshot / statement to a transaction. Stored as the original file, never altered or removed.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireCashAdmin();
  if (auth.error) return auth.error;
  const { data: txn } = await auth.admin.from("cash_transactions").select("id").eq("id", params.id).maybeSingle();
  if (!txn) return NextResponse.json({ error: "Transaction not found" }, { status: 404 });

  const form = await req.formData();
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) return NextResponse.json({ error: "Choose a file to attach." }, { status: 400 });

  const saved: any[] = [];
  for (const file of files) {
    const ext = ALLOWED[file.type] || (file.name.toLowerCase().match(/\.(jpe?g|png|pdf)$/)?.[1]?.replace("jpeg", "jpg"));
    if (!ext) return NextResponse.json({ error: `${file.name}: only JPG, PNG or PDF files can be attached.` }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: `${file.name} is larger than 20 MB.` }, { status: 400 });
    const contentType = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg";
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || `file.${ext}`;
    const path = `${params.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const { error: upErr } = await auth.admin.storage.from("cash-attachments").upload(path, Buffer.from(await file.arrayBuffer()), { contentType, upsert: false });
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
    const { data, error } = await auth.admin.from("cash_attachments").insert({ txn_id: params.id, storage_path: path, file_name: file.name.slice(0, 200), content_type: contentType, size_bytes: file.size, uploaded_by: auth.user!.id }).select("*").single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await audit(auth.admin, params.id, "attachment_added", auth.user!.id, { file: file.name });
    saved.push(data);
  }
  return NextResponse.json({ ok: true, attachments: saved });
}
