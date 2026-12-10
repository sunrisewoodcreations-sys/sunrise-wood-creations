import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user?.id).single();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { headerColor } = await req.json();
  if (typeof headerColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(headerColor.trim())) {
    return NextResponse.json({ error: "Pick a valid color" }, { status: 400 });
  }
  const { error } = await supabase.from("site_appearance").update({ header_color: headerColor.trim().toUpperCase(), updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
