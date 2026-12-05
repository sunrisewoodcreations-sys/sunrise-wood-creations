import { createClient } from "@/lib/supabase/server";
import { isDemoAccountRequest } from "@/lib/demoMode";
import AddCustomerForm from "@/components/AddCustomerForm";
import CustomersTable from "@/components/CustomersTable";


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

  if (query) {
    customersQuery = customersQuery.or(`full_name.ilike.%${query}%,email.ilike.%${query}%,phone.ilike.%${query}%`);
  }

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

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <form method="GET" className="flex-1 min-w-[240px]">
          <input
            name="q"
            defaultValue={query}
            placeholder="Search customers by name, email, or phone..."
            className="w-full px-3 py-2.5 border border-[#1E3A5F]/15 rounded-md text-sm"
          />
        </form>
        <a
          href="/api/export/customers"
          className="border border-[#1E3A5F]/20 text-[#1E3A5F] px-3 py-2 rounded-md text-xs font-semibold hover:bg-cream whitespace-nowrap"
        >
          Export CSV
        </a>
      </div>

      <AddCustomerForm />

      <CustomersTable rows={rows} />
    </div>
  );
}
