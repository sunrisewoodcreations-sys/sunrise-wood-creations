import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CashTxn, todayEastern } from "@/lib/cash";
import CashManager from "@/components/cash/CashManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cash Management" };

export default async function CashPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role, is_demo_account").eq("id", user?.id).single();
  if (p?.role !== "admin" || p?.is_demo_account) redirect("/admin/dashboard");

  const admin = createAdminClient();
  const [{ data: txns }, { data: atts }] = await Promise.all([
    admin.from("cash_transactions").select("*").order("txn_date", { ascending: false }).limit(20000),
    admin.from("cash_attachments").select("txn_id").limit(50000)
  ]);
  const counts: Record<string, number> = {};
  (atts || []).forEach((a: any) => { counts[a.txn_id] = (counts[a.txn_id] || 0) + 1; });

  return (
    <div className="max-w-6xl">
      <h1 className="font-display text-2xl sm:text-3xl text-[#1E3A5F] mb-1 print:hidden">Cash Management</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-5 print:hidden">Track cash taken out of your personal and business accounts and when it goes back in. Anything not yet deposited carries forward into the next year automatically.</p>
      <CashManager txns={(txns || []) as CashTxn[]} attachCounts={counts} today={todayEastern()} />
    </div>
  );
}
