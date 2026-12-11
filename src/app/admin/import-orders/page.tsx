import ImportOrdersPreview from "@/components/ImportOrdersPreview";

export default function ImportOrdersPage() {
  return (
    <div>
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Import orders from Wave</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">
        Upload the invoices file from your Wave data export (CSV). If you also have the invoice items file, add it so each order shows what was on it.
      </p>
      <ImportOrdersPreview />
    </div>
  );
}
