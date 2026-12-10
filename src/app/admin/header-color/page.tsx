import { createClient } from "@/lib/supabase/server";
import HeaderColorForm from "@/components/HeaderColorForm";
import { normalizeHeaderColor } from "@/lib/headerColor";

export default async function HeaderColorPage() {
  const supabase = createClient();
  const { data } = await supabase.from("site_appearance").select("header_color").eq("id", 1).maybeSingle();
  return (
    <div>
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Main page header color</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">
        The bar across the top of your public website. Text switches between white and dark on its own so it stays readable.
      </p>
      <HeaderColorForm initialColor={normalizeHeaderColor(data?.header_color)} />
    </div>
  );
}
