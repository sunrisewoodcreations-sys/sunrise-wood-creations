import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CashTxn, TYPE_LABEL, accountLabel, accountingLabel, fmtCents, fmtDate, withdrawalState } from "@/lib/cash";
import CashTxnActions from "@/components/cash/CashTxnActions";
import PrintButton from "@/components/cash/PrintButton";
import { ClassBadge, StatusBadge } from "@/components/cash/ui";

export const dynamic = "force-dynamic";

const Row = ({ k, v }: { k: string; v?: React.ReactNode }) => (
  <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[#1E3A5F]/10 text-sm"><div className="text-[#1E3A5F]/60">{k}</div><div className="col-span-2 text-[#1E3A5F] font-medium break-words">{v || <span className="text-[#1E3A5F]/30">—</span>}</div></div>
);

export default async function CashTxnPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: p } = await supabase.from("profiles").select("role, is_demo_account").eq("id", user?.id).single();
  if (p?.role !== "admin" || p?.is_demo_account) redirect("/admin/dashboard");

  const admin = createAdminClient();
  const [{ data: all }, { data: atts }, { data: log }] = await Promise.all([
    admin.from("cash_transactions").select("*").limit(20000),
    admin.from("cash_attachments").select("*").eq("txn_id", params.id).order("uploaded_at"),
    admin.from("cash_audit_log").select("*").eq("txn_id", params.id).order("created_at", { ascending: true })
  ]);
  const txns = (all || []) as CashTxn[];
  const t = txns.find(x => x.id === params.id);
  if (!t) notFound();
  const parent = t.original_txn_id ? txns.find(x => x.id === t.original_txn_id) : null;
  const st = t.txn_type === "withdrawal" ? withdrawalState(t, txns) : null;
  const printedAt = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });

  // Linked records shown for the parent withdrawal when looking at a deposit, so the whole story is on one page.
  const siblings = parent ? withdrawalState(parent, txns) : null;

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-3 mb-4 print:hidden">
        <Link href="/admin/cash" className="text-sm text-[#1E3A5F] underline">← Cash Management</Link>
        <PrintButton />
      </div>

      <div className="hidden print:block mb-4">
        <div className="text-xs text-gray-500">Sunrise Wood Creations LLC · Cash transaction record</div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-1">
        <h1 className="font-display text-2xl text-[#1E3A5F]">{t.txn_code}</h1>
        <span className="text-sm font-semibold text-[#1E3A5F]">{TYPE_LABEL[t.txn_type]}</span>
        <ClassBadge cls={t.account_class} />
        {t.voided_at ? <StatusBadge s="voided" /> : st ? <StatusBadge s={st.status} /> : null}
      </div>
      <p className="text-3xl font-bold text-[#1E3A5F] mb-4">{fmtCents(t.amount_cents)}</p>
      {t.voided_at && <p className="text-sm text-ember mb-3">Voided {fmtDate(t.voided_at)}: {t.void_reason}. This record is kept for the audit trail and is not counted in any totals.</p>}

      <section className="mb-6">
        <Row k="Transaction date" v={fmtDate(t.txn_date)} />
        <Row k={t.txn_type === "deposit" ? "Bank account receiving the money" : "Bank and account"} v={accountLabel(t)} />
        <Row k="Personal or business" v={t.account_class === "business" ? "Business" : "Personal"} />
        {t.txn_type === "transfer" && <Row k="Destination" v={`${t.destination_account || ""}${t.destination_class ? ` (${t.destination_class})` : ""}`} />}
        <Row k="Purpose" v={t.purpose} />
        <Row k="Cash location" v={t.cash_location} />
        <Row k="Accounting classification" v={accountingLabel(t.accounting_class)} />
        <Row k="Bank reference" v={t.reference} />
        {parent && <Row k="Original withdrawal" v={<span><Link className="underline" href={`/admin/cash/${parent.id}`}>{parent.txn_code}</Link> · {fmtDate(parent.txn_date)} · {fmtCents(parent.amount_cents)} · {accountLabel(parent)}</span>} />}
        <Row k="Notes" v={t.notes} />
        <Row k="Recorded" v={new Date(t.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })} />
      </section>

      {st && (
        <section className="mb-6">
          <h2 className="font-display text-lg text-[#1E3A5F] mb-2">Reconciliation</h2>
          <div className="grid grid-cols-3 gap-2 mb-3 text-center">
            <div className="border border-[#1E3A5F]/15 rounded-lg p-2"><div className="text-[11px] text-[#1E3A5F]/60">Withdrawn</div><div className="font-bold">{fmtCents(t.amount_cents)}</div></div>
            <div className="border border-[#1E3A5F]/15 rounded-lg p-2"><div className="text-[11px] text-[#1E3A5F]/60">Returned / accounted for</div><div className="font-bold">{fmtCents(st.applied)}</div></div>
            <div className="border border-[#1E3A5F]/15 rounded-lg p-2"><div className="text-[11px] text-[#1E3A5F]/60">Remaining outstanding</div><div className={`font-bold ${st.remaining ? "text-ember" : "text-sage"}`}>{fmtCents(st.remaining)}</div></div>
          </div>
          {st.linked.length === 0 ? <p className="text-sm text-[#1E3A5F]/60">No deposits linked yet. {st.remaining > 0 && `Outstanding for ${st.ageDays} days.`}</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-[#1E3A5F]/60"><th className="py-1">Record</th><th>Date</th><th>Type</th><th>Account</th><th className="text-right">Amount</th></tr></thead><tbody>
              {st.linked.map(l => <tr key={l.id} className="border-t border-[#1E3A5F]/10"><td className="py-1.5"><Link className="underline" href={`/admin/cash/${l.id}`}>{l.txn_code}</Link></td><td>{fmtDate(l.txn_date)}</td><td>{TYPE_LABEL[l.txn_type]}</td><td>{accountLabel(l)}</td><td className="text-right">{fmtCents(l.amount_cents)}</td></tr>)}
            </tbody></table>
          )}
        </section>
      )}
      {siblings && !t.voided_at && (
        <section className="mb-6">
          <h2 className="font-display text-lg text-[#1E3A5F] mb-2">Status of the original withdrawal</h2>
          <p className="text-sm text-[#1E3A5F]">{parent!.txn_code}: {fmtCents(parent!.amount_cents)} withdrawn, {fmtCents(siblings.applied)} returned or accounted for, <strong>{fmtCents(siblings.remaining)} still outstanding</strong>.</p>
        </section>
      )}

      <section className="mb-6">
        <h2 className="font-display text-lg text-[#1E3A5F] mb-2">Supporting documents</h2>
        {(atts || []).length === 0 ? <p className="text-sm text-[#1E3A5F]/60">No receipts or screenshots attached yet.</p> : (
          <div className="grid sm:grid-cols-2 gap-3">
            {(atts || []).map((a: any) => (
              <figure key={a.id} className="border border-[#1E3A5F]/15 rounded-lg p-2 break-inside-avoid">
                {a.content_type.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/cash/attachments/${a.id}`} alt={`Attachment: ${a.file_name}`} className="w-full max-h-72 object-contain" />
                ) : (
                  <div className="h-24 flex items-center justify-center text-sm text-[#1E3A5F]/70">PDF document</div>
                )}
                <figcaption className="text-xs text-[#1E3A5F]/70 mt-1 break-words">{a.file_name} · {new Date(a.uploaded_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}
                  <span className="print:hidden"> · <a className="underline" href={`/api/cash/attachments/${a.id}`} target="_blank" rel="noreferrer">Open</a> · <a className="underline" href={`/api/cash/attachments/${a.id}?download=1`}>Download</a></span></figcaption>
              </figure>
            ))}
          </div>
        )}
      </section>

      <div className="print:hidden"><CashTxnActions txn={t} all={txns} /></div>

      <section className="mb-6 print:break-before-auto">
        <h2 className="font-display text-lg text-[#1E3A5F] mb-2">Change history</h2>
        <ul className="text-xs text-[#1E3A5F]/70 space-y-1">
          {(log || []).map((l: any) => (
            <li key={l.id}>{new Date(l.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })} · <strong>{l.action.replace("_", " ")}</strong>
              {l.action === "edited" && l.details?.changes ? `: ${Object.entries(l.details.changes).map(([k, v]: any) => `${k.replace(/_/g, " ")} "${v.from ?? ""}" → "${v.to ?? ""}"`).join("; ")}` : ""}
              {l.action === "voided" ? `: ${l.details?.reason}` : ""}{l.action === "attachment_added" ? `: ${l.details?.file}` : ""}</li>
          ))}
        </ul>
      </section>
      <p className="hidden print:block text-[10px] text-gray-500 mt-6">Printed {printedAt} (Eastern). This record documents the movement of cash and does not by itself determine tax treatment.</p>
    </div>
  );
}
