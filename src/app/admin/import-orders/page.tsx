import WaveImporter from "@/components/WaveImporter";

export default function ImportOrdersPage() {
  return (
    <div>
      <h1 className="font-display text-2xl text-[#1E3A5F] mb-1">Import orders from Wave</h1>
      <p className="text-sm text-[#1E3A5F]/60 mb-6">
        Add the three files from Wave (invoice data and payments, invoice data and line items, and customers) as CSV. The columns are matched for you.
      </p>
      <WaveImporter />
    </div>
  );
}
