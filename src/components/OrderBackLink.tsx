"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Goes back to the Orders list by default. If you opened the order from a
// customer's page, it goes back there instead.
export default function OrderBackLink({ customerId, customerName }: { customerId: string; customerName: string }) {
  const [fromCustomer, setFromCustomer] = useState(false);
  useEffect(() => {
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      if (ref && ref.origin === window.location.origin && ref.pathname.startsWith("/admin/customers")) setFromCustomer(true);
    } catch {}
  }, []);
  return fromCustomer ? (
    <Link href={`/admin/customers/${customerId}`} className="text-sm text-[#1E3A5F]/60 inline-block">
      ← Back to {customerName}
    </Link>
  ) : (
    <Link href="/admin/orders" className="text-sm text-[#1E3A5F]/60 inline-block">
      ← Back to orders
    </Link>
  );
}
