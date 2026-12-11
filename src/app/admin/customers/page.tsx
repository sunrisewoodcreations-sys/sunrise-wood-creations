import { createClient } from "@/lib/supabase/server";
import { isDemoAccountRequest } from "@/lib/demoMode";
import AddCustomerForm from "@/components/AddCustomerForm";
import CustomersWithSearch from "@/components/CustomersWithSearch";


export default async function CustomersPage({ searchParams }: { searchParams: { q?: string } }) {
  const supabase = createClient();
  const query = searchParams.q?.trim() || "";

  const isDemoAccount = await isDemoAccountRequest();

  let customersQuery = supabase
    .from("profiles")
    .select("id, full_name, email, phone, has_real_email, orders:orders(price_cents, amount_paid_cents)")
    .eq("role", "customer")
    .eq("is_demo", isDemoAccount)
    .order("full_name");

  const { data: customers } = await customersQuery;

  const rows = (customers || []).map((c: any) => {
    const orders = c.orders || [];
    const totalSalesCents = orders.reduce((sum: number, o: any) => sum + (o.price_cents || 0), 0);
    const totalPaidCents = orders.reduce((sum: number, o: any) => sum + (o.amount_paid_cents || 0), 0);
    const owedCents = totalSalesCents - totalPaidCents;
    return {
      ...c,
      orderCount: orders.length,
      totalSales: totalSalesCents / 100,
      totalPaid: totalPaidCents / 100,
      owed: owedCents / 100
    };
  });

  return (
    <div>
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Customers</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">Search, view, add and delete customers.</p>

      <CustomersWithSearch rows={rows} initialQuery={query}>
        <AddCustomerForm />
      </CustomersWithSearch>
    </div>
  );
}
