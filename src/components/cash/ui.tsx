"use client";

import Link from "next/link";
import { CashTxn, WithdrawalState, accountLabel, fmtCents, fmtDate, TYPE_LABEL } from "@/lib/cash";

export const inputCls = "w-full border border-[#1E3A5F]/20 rounded-md px-3 py-2 text-sm bg-white";
export const labelCls = "block text-xs font-semibold text-[#1E3A5F] mb-1";
export const btnPrimary = "bg-[#1E3A5F] text-white font-semibold rounded-lg px-4 py-2 text-sm hover:bg-[#16304f] disabled:opacity-60";
export const btnGhost = "border border-[#1E3A5F]/25 text-[#1E3A5F] font-semibold rounded-lg px-4 py-2 text-sm hover:bg-[#1E3A5F]/5";

export function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "plain" }) {
  const color = tone === "good" ? "text-sage" : tone === "warn" ? "text-ember" : "text-[#1E3A5F]";
  return (
    <div className="bg-white border border-[#1E3A5F]/10 rounded-xl p-4 shadow-sm">
      <div className="text-[11px] uppercase tracking-wide text-[#1E3A5F]/60 font-semibold">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${color}`}>{value}</div>
      {sub && <div className="text-xs text-[#1E3A5F]/50 mt-1">{sub}</div>}
    </div>
  );
}

export function ClassBadge({ cls }: { cls: "personal" | "business" }) {
  return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${cls === "business" ? "bg-[#1E3A5F]/10 text-[#1E3A5F]" : "bg-amber-100 text-amber-800"}`}>{cls === "business" ? "Business" : "Personal"}</span>;
}

export function StatusBadge({ s }: { s: WithdrawalState["status"] | "voided" }) {
  const map = {
    outstanding: ["Outstanding", "bg-red-100 text-red-800"],
    partial: ["Partly returned", "bg-amber-100 text-amber-800"],
    reconciled: ["Reconciled", "bg-green-100 text-green-800"],
    voided: ["Voided", "bg-gray-200 text-gray-600"]
  } as const;
  return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${map[s][1]}`}>{map[s][0]}</span>;
}

export function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-2.5 whitespace-nowrap ${right ? "text-right" : "text-left"}`}>{children}</th>;
}
export function Td({ children, right, className = "" }: { children?: React.ReactNode; right?: boolean; className?: string }) {
  return <td className={`px-3 py-2.5 ${right ? "text-right whitespace-nowrap" : ""} ${className}`}>{children}</td>;
}

export function TableWrap({ children, min = "min-w-[720px]" }: { children: React.ReactNode; min?: string }) {
  return (
    <div className="overflow-x-auto bg-white border border-[#1E3A5F]/10 rounded-xl shadow-sm">
      <table className={`w-full text-sm ${min}`}>{children}</table>
    </div>
  );
}
export const THead = ({ children }: { children: React.ReactNode }) => (
  <thead><tr className="bg-[#1E3A5F] text-white text-[11px] uppercase tracking-wide">{children}</tr></thead>
);

export function IdLink({ t }: { t: CashTxn }) {
  return <Link href={`/admin/cash/${t.id}`} className="font-semibold text-[#1E3A5F] underline whitespace-nowrap">{t.txn_code}</Link>;
}

/** A compact one-line description used in lists of linked records. */
export function LinkedLine({ t }: { t: CashTxn }) {
  return <span>{TYPE_LABEL[t.txn_type]} {fmtCents(t.amount_cents)} on {fmtDate(t.txn_date)} ({accountLabel(t)})</span>;
}
