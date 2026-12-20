"use client";
import { btnPrimary } from "./ui";
export default function PrintButton() {
  return <button type="button" className={btnPrimary} onClick={() => window.print()}>Print Transaction</button>;
}
