import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { paymentLinesForInvoice } from "@/lib/payments";
import fs from "fs";
import path from "path";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendInvoiceEmail, sendLowStockAlert, sendAdminFinalInvoiceCopy } from "@/lib/email";
import { shouldNotify } from "@/lib/notify";
import { productLabel, ProductType } from "@/lib/statusSteps";
import { claimShelfUnitsForLine, releaseUnitsFromOrder } from "@/lib/builtUnits";
import { SALES_TAX_RATE } from "@/lib/tax";
import {
  InvoiceSettings, DEFAULT_INVOICE_SETTINGS, normalizeInvoiceSettings,
  PAYMENT_METHOD_LABELS, termsLabel, resolveDueDate, daysOverdue, easternDateString
} from "@/lib/invoiceSettings";

// Same brand palette already used in the redesigned customer emails —
// kept as the single source of truth for both, rather than a separate
// invoice-only color set that could drift out of sync.
const WALNUT = rgb(0.1176, 0.2275, 0.3725); // #1E3A5F
const WALNUT_DARK = rgb(0.180, 0.141, 0.125); // #2E2420
const CREAM = rgb(0.980, 0.965, 0.933); // #FAF6EE
const WHITE = rgb(1, 1, 1);
const EMBER = rgb(0.651, 0.239, 0.184); // #A63D2F (barn red)
const SAGE = rgb(0.310, 0.478, 0.333); // #4F7A55
const GRAY = rgb(0.455, 0.396, 0.357); // #74655B, matches email footer text
const MUTED_TAN = rgb(0.659, 0.588, 0.518); // matches email's muted #a89684
const LIGHT_LINE = rgb(0.902, 0.863, 0.796); // matches email's card border #E6DCCB
const ROW_SHADE = rgb(0.988, 0.965, 0.918); // very light cream for zebra striping

// Same fallback values already used in email.ts if the live site_settings
// read fails for any reason — never a second, different hardcoded copy.
const DEFAULT_CONTACT_PHONE = "(269) 762-1460";
const DEFAULT_CONTACT_EMAIL = "sunrisewoodcreations@gmail.com";

// Same idea as email.ts's getContactInfo() — reads the real, existing
// business contact info from site_settings (the same source the website
// footer and emails already use) instead of a hardcoded literal.
async function getInvoiceContactInfo(admin: ReturnType<typeof createAdminClient>): Promise<{ phone: string; email: string }> {
  try {
    const { data } = await admin.from("site_settings").select("data").eq("id", 1).single();
    const contact = (data?.data as any)?.contact;
    if (contact?.phone && contact?.email) {
      return { phone: contact.phone, email: contact.email };
    }
  } catch {
    // Fall through to the defaults below.
  }
  return { phone: DEFAULT_CONTACT_PHONE, email: DEFAULT_CONTACT_EMAIL };
}

// Payment methods / instructions / default terms set in Admin > Invoice
// Settings. Any failure just means "no extras" — the invoice then looks
// exactly as it did before these settings existed.
async function getInvoiceSettings(admin: ReturnType<typeof createAdminClient>): Promise<InvoiceSettings> {
  try {
    const { data } = await admin.from("site_settings").select("data").eq("id", 1).single();
    return normalizeInvoiceSettings((data?.data as any)?.invoice);
  } catch {
    return DEFAULT_INVOICE_SETTINGS;
  }
}

// Single source of truth for displaying an invoice number as
// "YYYY-NNNN" — used everywhere an invoice number is shown, so the
// format only ever needs to change in one place.
export function formatInvoiceNumber(year: number, number: number): string {
  return `${year}-${number}`;
}

type InvoiceLineItem = {
  description: string;
  quantity: number;
  lineTotalCents: number; // this item's share of the tax-inclusive total
  // The real, exact per-unit tax-inclusive price, when it's already known
  // (from order_items.unit_price_cents) — lets the invoice compute the
  // displayed unit price directly instead of dividing lineTotalCents back
  // down by quantity, which only recovers what this value already was.
  unitPriceCentsInclusive?: number;
};

// Checks one product's stock against its own threshold, and sends a
// warning email the first time it dips at or below that line. Won't send
// again for the same dip — the alert flag only resets when someone
// manually restocks it back above the threshold (see the products PATCH route).
async function checkAndSendLowStockAlert(admin: ReturnType<typeof createAdminClient>, productId: string) {
  const { data: product } = await admin
    .from("products")
    .select("name, stock_quantity, low_stock_threshold, low_stock_alert_sent")
    .eq("id", productId)
    .maybeSingle();

  if (!product) return;
  const stock = product.stock_quantity || 0;
  const threshold = product.low_stock_threshold || 0;

  if (stock <= threshold && !product.low_stock_alert_sent) {
    try {
      await sendLowStockAlert({ productName: product.name, remainingStock: stock, threshold });
      await admin.from("products").update({ low_stock_alert_sent: true }).eq("id", productId);
    } catch (err) {
      console.error("Low-stock alert failed to send:", err);
    }
  }
}

export async function buildInvoicePdf(opts: {
  invoiceNumber: number;
  invoiceYear: number;
  invoiceDate: Date;
  dueDate?: string | null;
  customerName: string;
  customerEmail?: string;
  deliveryAddress?: string | null;
  lineItems: InvoiceLineItem[];
  totalCents: number;
  paidCents: number;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  // Each payment (amount + method). When present, replaces the single "Paid By" line.
  payments?: { amount_cents: number; method: string | null; reference: string | null }[];
  contactPhone: string;
  contactEmail: string;
  settings?: InvoiceSettings;
  // Test hook only: lets a script pretend it's a different day.
  now?: Date;
}): Promise<Buffer> {
  const settings = opts.settings || DEFAULT_INVOICE_SETTINGS;
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Serif for headings only (business name, "INVOICE", section labels) —
  // echoes the Georgia serif used for headings in the redesigned customer
  // emails, while body/data text stays on the clean Helvetica already used
  // here, for readability.
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const { width, height } = page.getSize();
  const marginX = 40;
  const rightEdge = width - marginX;

  function rightAlignedText(text: string, rightX: number, y: number, size: number, useFont: typeof font, color: ReturnType<typeof rgb>) {
    const w = useFont.widthOfTextAtSize(text, size);
    page.drawText(text, { x: rightX - w, y, size, font: useFont, color });
  }

  function formatCurrency(cents: number): string {
    return cents < 0 ? `-$${Math.abs(cents / 100).toFixed(2)}` : `$${(cents / 100).toFixed(2)}`;
  }

  // Simple word-wrap capped at 2 lines, with an ellipsis if a description
  // still doesn't fit — so a long product/order title never overruns the
  // Qty/Price/Amount columns to its right.
  function wrapText(text: string, maxWidth: number, useFont: typeof font, size: number, maxLines = 2): string[] {
    const words = text.split(" ");
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (!current || useFont.widthOfTextAtSize(test, size) <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = word;
        if (lines.length === maxLines) break;
      }
    }
    if (lines.length < maxLines && current) lines.push(current);
    const consumedWords = lines.join(" ").split(" ").length;
    if (consumedWords < words.length && lines.length >= maxLines) {
      let lastLine = lines[maxLines - 1];
      while (lastLine.length > 0 && useFont.widthOfTextAtSize(lastLine + "…", size) > maxWidth) {
        lastLine = lastLine.slice(0, -1);
      }
      lines[maxLines - 1] = lastLine + "…";
    }
    return lines.slice(0, maxLines);
  }

  // Wraps free text (keeping the person's own line breaks), hard-breaking
  // any single word too long for the width, and cutting off with an
  // ellipsis after maxLines so it can never run off its card.
  function wrapParagraphs(text: string, maxWidth: number, useFont: typeof font, size: number, maxLines: number): string[] {
    const out: string[] = [];
    for (const para of text.split("\n")) {
      if (!para.trim()) { out.push(""); continue; }
      let current = "";
      for (let word of para.split(/\s+/).filter(Boolean)) {
        while (useFont.widthOfTextAtSize(word, size) > maxWidth) {
          let cut = word.length - 1;
          while (cut > 1 && useFont.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut--;
          if (current) { out.push(current); current = ""; }
          out.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const test = current ? `${current} ${word}` : word;
        if (!current || useFont.widthOfTextAtSize(test, size) <= maxWidth) current = test;
        else { out.push(current); current = word; }
      }
      if (current) out.push(current);
    }
    while (out.length && out[out.length - 1] === "") out.pop();
    if (out.length > maxLines) {
      const kept = out.slice(0, maxLines);
      let last = kept[maxLines - 1];
      while (last.length > 0 && useFont.widthOfTextAtSize(last + "…", size) > maxWidth) last = last.slice(0, -1);
      kept[maxLines - 1] = last + "…";
      return kept;
    }
    return out;
  }

  // ===== HEADER =====
  const headerHeight = 104;
  page.drawRectangle({ x: 0, y: height - headerHeight, width, height: headerHeight, color: WALNUT_DARK });
  page.drawRectangle({ x: 0, y: height - headerHeight - 3, width, height: 3, color: EMBER });

  let logoWidth = 0;
  try {
    const logoBytes = fs.readFileSync(path.join(process.cwd(), "public", "logo-header.png"));
    const logoImage = await doc.embedPng(logoBytes);
    const logoHeight = 88;
    logoWidth = (logoImage.width / logoImage.height) * logoHeight;
    page.drawImage(logoImage, { x: marginX, y: height - headerHeight / 2 - logoHeight / 2, width: logoWidth, height: logoHeight });
  } catch {
    // Logo is a nice-to-have here — if it's ever missing, the invoice
    // still generates correctly with just the business name as text.
  }

  const textX = marginX + logoWidth + (logoWidth > 0 ? 18 : 0);
  page.drawText("Sunrise Wood Creations LLC", { x: textX, y: height - 46, size: 17, font: serif, color: WHITE });
  page.drawText(`Lawrence, Michigan  ·  ${opts.contactPhone}`, { x: textX, y: height - 65, size: 9.5, font, color: CREAM });
  page.drawText(opts.contactEmail, { x: textX, y: height - 80, size: 9.5, font, color: CREAM });

  // ===== INVOICE HEADING + META =====
  let y = height - headerHeight - 44;
  page.drawText("INVOICE", { x: marginX, y, size: 24, font: serif, color: WALNUT });

  const total = opts.totalCents / 100;
  const paid = opts.paidCents / 100;
  const due = total - paid;
  const isPaidInFull = due <= 0;

  const metaLabelX = width - 210;
  const metaValueRight = rightEdge;
  function metaRow(label: string, value: string, yy: number, color?: ReturnType<typeof rgb>, valueBold?: boolean) {
    page.drawText(label, { x: metaLabelX, y: yy, size: 9.5, font: bold, color: GRAY });
    rightAlignedText(value, metaValueRight, yy, 10.5, valueBold ? bold : font, color || WALNUT);
  }
  let metaY = height - headerHeight - 22;
  metaRow("Invoice #", formatInvoiceNumber(opts.invoiceYear, opts.invoiceNumber), metaY); metaY -= 17;
  metaRow(
    "Invoice Date",
    opts.invoiceDate.toLocaleDateString("en-US", { timeZone: "America/New_York", year: "numeric", month: "long", day: "numeric" }),
    metaY
  ); metaY -= 17;
  // Only shown when the order actually has one set — this is the
  // order's own due date (orders.due_date, the same field already
  // used everywhere else in the app for "due this week," "overdue,"
  // etc.), not a separate invented payment-terms date. Since this is a
  // pay-at-pickup business with no net-terms invoicing, this date
  // already represents when final payment is expected.
  // Default payment terms (Admin > Invoice Settings) only fill in a due
  // date when the order has none of its own; the order's date always wins.
  const dueYmd = resolveDueDate(opts.dueDate, opts.invoiceDate, settings.termsDays);
  const overdueDays = daysOverdue(dueYmd, opts.totalCents - opts.paidCents, opts.now);
  const termsText = termsLabel(settings.termsDays);
  if (termsText) {
    metaRow("Terms", termsText, metaY); metaY -= 17;
  }
  if (dueYmd) {
    const [dy, dm, dd] = dueYmd.split("-").map(Number);
    const dueDateObj = new Date(Date.UTC(dy, dm - 1, dd, 12));
    metaRow("Due Date", dueDateObj.toLocaleDateString("en-US", { timeZone: "America/New_York", year: "numeric", month: "long", day: "numeric" }), metaY, overdueDays > 0 ? EMBER : undefined, overdueDays > 0);
    metaY -= 17;
  }
  metaRow("Status", isPaidInFull ? "Paid in Full" : overdueDays > 0 ? "Overdue" : "Balance Due", metaY, isPaidInFull ? SAGE : EMBER, true);
  // A red tag beside the INVOICE heading so an overdue invoice is obvious at a glance.
  if (overdueDays > 0) {
    const tag = `OVERDUE  ·  ${overdueDays} DAY${overdueDays === 1 ? "" : "S"}`;
    const tagW = bold.widthOfTextAtSize(tag, 9.5) + 20;
    page.drawRectangle({ x: marginX + 120, y: y - 5, width: tagW, height: 22, color: EMBER });
    page.drawText(tag, { x: marginX + 130, y: y + 2, size: 9.5, font: bold, color: WHITE });
  }
  // How it was paid, when recorded (and something has been paid). Several
  // payments each get their own row: "Venmo #abc   $100.00".
  if (opts.paidCents > 0 && opts.payments && opts.payments.length > 0) {
    for (const line of paymentLinesForInvoice(opts.payments, PAYMENT_METHOD_LABELS)) {
      metaY -= 17;
      metaRow(`Paid: ${line.label}`, `$${(line.cents / 100).toFixed(2)}`, metaY);
    }
  } else {
    const methodLabel = PAYMENT_METHOD_LABELS[opts.paymentMethod || ""];
    if (methodLabel && opts.paidCents > 0) {
      metaY -= 17;
      metaRow("Paid By", methodLabel, metaY);
      if (opts.paymentReference) {
        metaY -= 17;
        metaRow(opts.paymentMethod === "check" ? "Check #" : opts.paymentMethod === "card" ? "Reference" : "Transaction #", opts.paymentReference.length > 26 ? opts.paymentReference.slice(0, 26) + "..." : opts.paymentReference, metaY);
      }
    }
  }

  // ===== BILL TO =====
  y -= 50;
  page.drawText("BILL TO", { x: marginX, y, size: 9, font: bold, color: GRAY });
  y -= 18;
  page.drawText(opts.customerName, { x: marginX, y, size: 13, font: bold, color: WALNUT });
  if (opts.customerEmail) {
    y -= 16;
    page.drawText(opts.customerEmail, { x: marginX, y, size: 10, font, color: GRAY });
  }
  // Delivery orders: show where it's going.
  if (opts.deliveryAddress) {
    y -= 22;
    page.drawText("DELIVER TO", { x: marginX, y, size: 9, font: bold, color: GRAY });
    for (const line of wrapText(opts.deliveryAddress, metaLabelX - marginX - 20, font, 10, 3)) {
      y -= 14;
      page.drawText(line, { x: marginX, y, size: 10, font, color: WALNUT });
    }
  }
  y -= 46;

  // ===== LINE ITEMS TABLE =====
  const col = { descRight: 330, qtyRight: 400, priceRight: 480, amountRight: rightEdge };
  const rowPaddingV = 14;
  const lineHeight = 13;
  const bodySize = 10;

  page.drawRectangle({ x: marginX, y: y - 8, width: rightEdge - marginX, height: 28, color: CREAM });
  const headerTextY = y + 2;
  page.drawText("ITEM", { x: marginX + 8, y: headerTextY, size: 9, font: bold, color: WALNUT });
  rightAlignedText("QTY", col.qtyRight, headerTextY, 9, bold, WALNUT);
  rightAlignedText("PRICE", col.priceRight, headerTextY, 9, bold, WALNUT);
  rightAlignedText("AMOUNT", col.amountRight - 8, headerTextY, 9, bold, WALNUT);
  y -= 28;

  function formatCurrencyLocal(cents: number): string {
    return formatCurrency(cents);
  }

  // Every line's Amount is DERIVED from its (rounded) unit Price by
  // multiplying by quantity — never independently rounded from a
  // separate division — so "Qty x Price = Amount" holds exactly on
  // every row, by construction. Subtotal is the sum of these already-
  // consistent line amounts; tax is computed as whatever's left over
  // to reach the total (Total - Subtotal), the same way it already
  // absorbs rounding in the shared backOutTax() used elsewhere in the
  // app — so "Subtotal + Tax = Total" also holds exactly, always.
  let subtotalCents = 0;
  const descMaxWidth = col.descRight - (marginX + 8) - 10;
  // Reserves enough room below for the totals box + notes card + footer
  // (roughly 300pt) so a long item list can never run into them. The
  // original had an equivalent single-page cap ("if (y < 140) break")
  // sized for its shorter totals section — this is the same safeguard,
  // recalibrated for the new, taller totals/notes sections.
  // "How to pay" card: sits to the left of the totals box (empty space
  // today), only when something is enabled AND there's a balance left.
  // Computed up front so a tall card can make the item list stop earlier.
  const totalsBoxWidth = 260;
  const totalsBoxHeight = 24 * 4 + 16 + 10 + 34;
  const payCardWidth = (rightEdge - totalsBoxWidth) - 20 - marginX;
  const payMethodNames = settings.paymentMethods.map(k => PAYMENT_METHOD_LABELS[k]).filter(Boolean);
  const showPayCard = !isPaidInFull && (payMethodNames.length > 0 || !!settings.paymentInstructions);
  const payMethodLines = payMethodNames.length ? wrapParagraphs(payMethodNames.join("  ·  "), payCardWidth - 28, bold, 10, 3) : [];
  const payInstrLines = settings.paymentInstructions ? wrapParagraphs(settings.paymentInstructions, payCardWidth - 28, font, 9.5, 9) : [];
  const payCardHeight = showPayCard
    ? Math.max(totalsBoxHeight, 14 + 14 + (payMethodLines.length ? 16 + payMethodLines.length * 13 : 0) + (payInstrLines.length ? 10 + 14 + payInstrLines.length * 12.5 : 0) + 12)
    : 0;
  const minYForItems = 350 + Math.max(0, payCardHeight - totalsBoxHeight);
  let itemsShown = 0;

  function unitAndLineCents(item: InvoiceLineItem, qty: number): { unitPriceCents: number; lineAmountCents: number } {
    // Prefer the real, exact per-unit price when it's already known
    // (order_items.unit_price_cents) rather than recovering it by
    // dividing a combined total back down — this is exact, no rounding
    // needed at all, for the common case of a real stored unit price.
    const unitInclusiveCents = item.unitPriceCentsInclusive ?? Math.round(item.lineTotalCents / qty);
    const unitPriceCents = Math.round(unitInclusiveCents / (1 + SALES_TAX_RATE));
    return { unitPriceCents, lineAmountCents: unitPriceCents * qty };
  }

  for (const item of opts.lineItems) {
    const qty = Math.max(1, item.quantity || 1);
    const { unitPriceCents, lineAmountCents } = unitAndLineCents(item, qty);

    const wrapped = wrapText(item.description, descMaxWidth, font, bodySize);
    const rowHeight = Math.max(1, wrapped.length) * lineHeight + rowPaddingV;

    if (y - rowHeight < minYForItems && itemsShown > 0) break;

    subtotalCents += lineAmountCents;

    if (itemsShown % 2 === 1) {
      page.drawRectangle({ x: marginX, y: y - rowHeight + rowPaddingV - 4, width: rightEdge - marginX, height: rowHeight, color: ROW_SHADE });
    }

    const firstLineY = y - 6;
    wrapped.forEach((line, i) => {
      page.drawText(line, { x: marginX + 8, y: firstLineY - i * lineHeight, size: bodySize, font, color: WALNUT });
    });
    rightAlignedText(String(qty), col.qtyRight, firstLineY, bodySize, font, WALNUT);
    rightAlignedText(formatCurrencyLocal(unitPriceCents), col.priceRight, firstLineY, bodySize, font, WALNUT);
    rightAlignedText(formatCurrencyLocal(lineAmountCents), col.amountRight - 8, firstLineY, bodySize, font, WALNUT);

    y -= rowHeight;
    itemsShown++;
  }

  if (itemsShown < opts.lineItems.length) {
    const remaining = opts.lineItems.length - itemsShown;
    // Recompute the true subtotal from every item, not just the ones
    // shown, so the totals below are always correct even if the list
    // had to be cut short — same integer-cents method as above, just
    // applied across every item rather than only the visible ones.
    subtotalCents = opts.lineItems.reduce((sum, it) => {
      const qty = Math.max(1, it.quantity || 1);
      return sum + unitAndLineCents(it, qty).lineAmountCents;
    }, 0);
    page.drawText(`+ ${remaining} more item${remaining === 1 ? "" : "s"} — see full order details`, {
      x: marginX + 8, y: y - 8, size: 9, font, color: GRAY
    });
    y -= 20;
  }


  page.drawLine({ start: { x: marginX, y: y + 4 }, end: { x: rightEdge, y: y + 4 }, thickness: 1, color: LIGHT_LINE });

  const taxCents = opts.totalCents - subtotalCents;

  // ===== TOTALS BOX =====
  // Taller rows than before, both for the "much more visually prominent"
  // requirement and to help the page feel balanced rather than sparse.
  y -= 26;
  const totalsTopY = y;
  const totalsBoxX = rightEdge - totalsBoxWidth;
  const totalsRowH = 24;
  const dueBoxHeight = 34;
  const dueGap = 10;
  // 4 plain rows (Subtotal, Tax, Total, Amount Paid) plus the separate
  // Amount Due band below them, sized to actually contain both — computed
  // directly, rather than reusing the same running "ty" cursor for the
  // due band, which is what caused it to overlap Amount Paid before.
  // (totalsBoxHeight is computed above, next to the payment card.)
  page.drawRectangle({ x: totalsBoxX, y: y - totalsBoxHeight + totalsRowH, width: totalsBoxWidth, height: totalsBoxHeight, color: CREAM });

  let ty = y;
  function totalsRow(label: string, value: string, big?: boolean, color?: ReturnType<typeof rgb>) {
    const c = color || (big ? EMBER : WALNUT);
    page.drawText(label, { x: totalsBoxX + 14, y: ty, size: big ? 12 : 10.5, font: big ? bold : font, color: c });
    rightAlignedText(value, rightEdge - 14, ty, big ? 13 : 10.5, big ? bold : font, c);
    ty -= totalsRowH;
  }
  totalsRow("Subtotal", formatCurrencyLocal(subtotalCents));
  totalsRow(`Sales Tax (${(SALES_TAX_RATE * 100).toFixed(0)}%)`, formatCurrencyLocal(taxCents));
  page.drawLine({ start: { x: totalsBoxX + 14, y: ty + 14 }, end: { x: rightEdge - 14, y: ty + 14 }, thickness: 1, color: WALNUT });
  totalsRow("Total", `$${total.toFixed(2)}`, true, WALNUT);
  totalsRow("Amount Paid", `$${paid.toFixed(2)}`);
  // ty now sits just below "Amount Paid" — the Amount Due band starts a
  // clear gap further down from there, so it can never overlap the row above.
  const dueBoxTop = ty + totalsRowH - dueGap;
  const dueBoxBottom = dueBoxTop - dueBoxHeight;
  page.drawRectangle({ x: totalsBoxX, y: dueBoxBottom, width: totalsBoxWidth, height: dueBoxHeight, color: isPaidInFull ? SAGE : EMBER });
  const dueTextY = dueBoxBottom + (dueBoxHeight - 13) / 2 + 2;
  page.drawText("Amount Due", { x: totalsBoxX + 14, y: dueTextY, size: 14, font: bold, color: WHITE });
  rightAlignedText(`$${due.toFixed(2)}`, rightEdge - 14, dueTextY, 16, bold, WHITE);
  // ===== HOW TO PAY (left of the totals) =====
  let lowestBottom = dueBoxBottom;
  if (showPayCard) {
    const cardTop = totalsTopY + totalsRowH; // same top edge as the totals box
    const cardBottom = cardTop - payCardHeight;
    page.drawRectangle({ x: marginX, y: cardBottom, width: payCardWidth, height: payCardHeight, color: CREAM });
    let cy = cardTop - 22;
    page.drawText("HOW TO PAY", { x: marginX + 14, y: cy, size: 9, font: bold, color: GRAY });
    if (payMethodLines.length) {
      cy -= 18;
      page.drawText("We accept", { x: marginX + 14, y: cy, size: 8.5, font, color: GRAY });
      for (const line of payMethodLines) {
        cy -= 13;
        page.drawText(line, { x: marginX + 14, y: cy, size: 10, font: bold, color: WALNUT });
      }
    }
    if (payInstrLines.length) {
      cy -= 18;
      for (const line of payInstrLines) {
        page.drawText(line, { x: marginX + 14, y: cy, size: 9.5, font, color: WALNUT });
        cy -= 12.5;
      }
    }
    // The totals box's cream background reaches a little below the red bar;
    // that margin is already accounted for in the page spacing, so a card
    // the same height as the totals box moves nothing down.
    const totalsRectBottom = totalsTopY + totalsRowH - totalsBoxHeight;
    lowestBottom = Math.min(lowestBottom, cardBottom + (dueBoxBottom - totalsRectBottom));
  }
  y = lowestBottom - 54;

  // ===== NOTES =====
  // No dedicated per-invoice notes field exists in the data model today
  // (checked the invoices table directly) — these two lines are the
  // same standing notes text the invoice has always shown, just
  // restyled in a card matching the totals/table sections, not new or
  // invented content.
  const notesBoxHeight = 74;
  page.drawRectangle({ x: marginX, y: y - notesBoxHeight + 20, width: rightEdge - marginX, height: notesBoxHeight, color: CREAM });
  page.drawText("NOTES", { x: marginX + 14, y, size: 9, font: bold, color: GRAY });
  y -= 20;
  page.drawText("Thank you for your business!", { x: marginX + 14, y, size: 10, font, color: WALNUT });
  y -= 16;
  page.drawText("Sales tax collected in accordance with Michigan law.", { x: marginX + 14, y, size: 10, font, color: WALNUT });

  // ===== FOOTER (fixed at the bottom of the page, matching the emails) =====
  const footerY = 58;
  page.drawLine({ start: { x: marginX, y: footerY + 26 }, end: { x: rightEdge, y: footerY + 26 }, thickness: 1, color: LIGHT_LINE });
  const footerLine1 = `Sunrise Wood Creations LLC  ·  ${opts.contactPhone}  ·  ${opts.contactEmail}`;
  const footerLine1Width = font.widthOfTextAtSize(footerLine1, 9);
  page.drawText(footerLine1, { x: (width - footerLine1Width) / 2, y: footerY + 8, size: 9, font: bold, color: GRAY });
  const footerLine2 = "Handmade in Michigan  ·  Built to order  ·  Local pickup";
  const footerLine2Width = font.widthOfTextAtSize(footerLine2, 8.5);
  page.drawText(footerLine2, { x: (width - footerLine2Width) / 2, y: footerY - 8, size: 8.5, font, color: MUTED_TAN });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

// Call this whenever an order's payment changes, or when it's marked
// "picked_up" — each call generates and emails a fresh invoice reflecting
// the current total, amount paid, and balance due at that moment.
// Checks whether enough stock is on hand to cover every item on this
// order and, if so, deducts it and marks the order Ready for Pickup —
// all-or-nothing across every item (if even one linked item doesn't
// have enough stock, nothing gets deducted and the status stays as-is).
// Used both when generating an invoice (existing behavior, unchanged)
// and right at order creation (new — so an order that's already fully
// in stock skips straight to Ready for Pickup instead of waiting for a
// deposit or manual status change).
type StockLine = { kind: "item" | "order"; id: string; product_id: string; quantity: number; reserved: number };

async function loadStockLines(admin: ReturnType<typeof createAdminClient>, order: any): Promise<StockLine[]> {
  const { data: orderItems } = await admin.from("order_items").select("*").eq("order_id", order.id);
  if (orderItems && orderItems.length > 0) {
    return orderItems.filter((it: any) => it.product_id).map((it: any) => ({
      kind: "item" as const, id: it.id, product_id: it.product_id,
      quantity: it.quantity || 1, reserved: it.stock_reserved_qty || 0
    }));
  }
  if (order.product_id) {
    const { data: fresh } = await admin.from("orders").select("stock_reserved_qty").eq("id", order.id).maybeSingle();
    return [{ kind: "order", id: order.id, product_id: order.product_id, quantity: order.quantity || 1, reserved: (fresh as any)?.stock_reserved_qty || 0 }];
  }
  return [];
}

// Sets stock aside for an order the moment it is placed — as many pieces as
// are on the shelf, even if that is only part of the order (order of 3, 2 on
// hand: the 2 come off the shelf now, stock shows 0, 1 is left to build).
// Optionally limited to one product. Returns whether anything was set aside.
export async function reserveStockForOrder(
  admin: ReturnType<typeof createAdminClient>,
  order: any,
  onlyProductId?: string
): Promise<boolean> {
  let reservedAny = false;
  const lines = await loadStockLines(admin, order);
  for (const line of lines) {
    if (onlyProductId && line.product_id !== onlyProductId) continue;
    const need = line.quantity - line.reserved;
    if (need <= 0) continue;
    const { data: product } = await admin.from("products").select("stock_quantity").eq("id", line.product_id).maybeSingle();
    const stock = product?.stock_quantity || 0;
    const take = Math.min(stock, need);
    if (take <= 0) continue;
    // Record the reservation first; if that fails (e.g. migration not run),
    // leave stock alone rather than lose track of it.
    const { error: lineErr } = await admin
      .from(line.kind === "item" ? "order_items" : "orders")
      .update({ stock_reserved_qty: line.reserved + take }).eq("id", line.id);
    if (lineErr) { console.error("Stock reservation failed:", lineErr.message); continue; }
    await admin.from("products").update({ stock_quantity: stock - take }).eq("id", line.product_id);
    await claimShelfUnitsForLine(admin, order.id, { kind: line.kind, id: line.id, product_id: line.product_id }, take);
    await admin.from("product_stock_adjustments").insert({
      product_id: line.product_id, old_quantity: stock, new_quantity: stock - take,
      reason: `Set aside for order: ${order.title || order.id}`
    });
    await checkAndSendLowStockAlert(admin, line.product_id);
    reservedAny = true;
  }
  return reservedAny;
}

// Marks the order Ready for Pickup once every linked line is fully set aside.
// Returns true if the order is (now) fully covered.
export async function markOrderReadyIfCovered(admin: ReturnType<typeof createAdminClient>, order: any): Promise<boolean> {
  if (order.stock_deducted) return true;
  const lines = await loadStockLines(admin, order);
  if (lines.length === 0 || !lines.every(l => l.reserved >= l.quantity)) return false;
  await admin.from("orders").update({ status: "ready_for_pickup", stock_deducted: true }).eq("id", order.id);
  order.status = "ready_for_pickup";
  order.stock_deducted = true;
  // No scheduling email here — the caller sends the single "ready" email
  // (with the scheduling link folded in). See getOrCreatePickupSchedulingUrl().
  return true;
}

// Used at order creation and invoice time: set aside whatever is on hand,
// and skip straight to Ready only if the whole order is covered.
export async function checkStockAndAutoMarkReady(admin: ReturnType<typeof createAdminClient>, order: any): Promise<void> {
  if (order.stock_deducted) return;
  await reserveStockForOrder(admin, order);
  await markOrderReadyIfCovered(admin, order);
}

// One finished piece goes straight to a specific order (no change to shelf stock).
// Returns that order line, or null if the order has no unfilled line for the product.
export async function reserveBuiltUnitForOrder(admin: ReturnType<typeof createAdminClient>, order: any, productId: string): Promise<StockLine | null> {
  const lines = await loadStockLines(admin, order);
  const line = lines.find(l => l.product_id === productId && l.reserved < l.quantity);
  if (!line) return null;
  const { error } = await admin.from(line.kind === "item" ? "order_items" : "orders")
    .update({ stock_reserved_qty: line.reserved + 1 }).eq("id", line.id);
  return error ? null : line;
}

// Used when an order is deleted: puts set-aside pieces back on the shelf.
export async function releaseReservedStock(admin: ReturnType<typeof createAdminClient>, order: any): Promise<void> {
  // Already handed to the customer: nothing goes back on the shelf.
  if (["picked_up", "completed"].includes(order.status)) return;
  await releaseUnitsFromOrder(admin, order.id);
  const lines = await loadStockLines(admin, order);
  for (const line of lines) {
    // Orders that were fully covered under the older all-at-once rule have
    // stock_deducted set but no per-line count, so give back the full quantity.
    const back = order.stock_deducted ? Math.max(line.reserved, line.quantity) : line.reserved;
    if (back <= 0) continue;
    const { data: product } = await admin.from("products").select("stock_quantity").eq("id", line.product_id).maybeSingle();
    if (!product) continue;
    const old = product.stock_quantity || 0;
    await admin.from("products").update({ stock_quantity: old + back }).eq("id", line.product_id);
    await admin.from("product_stock_adjustments").insert({
      product_id: line.product_id, old_quantity: old, new_quantity: old + back,
      reason: `Order deleted, stock returned: ${order.title || order.id}`
    });
  }
}

export async function generateInvoicePdfForOrder(
  order: any,
  customer: { full_name: string; email?: string },
  // Redrawing an existing invoice must not touch stock or order status.
  opts: { skipStockCheck?: boolean } = {}
): Promise<{ pdfBuffer: Buffer; invoiceNumber: number; invoiceYear: number; paidInFull: boolean } | null> {
  const admin = createAdminClient();

  const { data: orderItems } = await admin
    .from("order_items")
    .select("id, product_id, title, quantity, unit_price_cents")
    .eq("order_id", order.id);

  const hasLineItems = orderItems && orderItems.length > 0;

  if (!opts.skipStockCheck) await checkStockAndAutoMarkReady(admin, order);

  // An order should only ever have ONE invoice number — reused and
  // updated in place as the balance changes (e.g. a deposit invoice
  // later becomes the final paid-in-full invoice at pickup), not a new
  // invoice number every time this function runs.
  const { data: existingInvoice } = await admin
    .from("invoices")
    .select("invoice_number, invoice_year")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Invoice numbers reset to 1100 at the start of each calendar year
  // (e.g. 2026-1100, then 2027-1100), so "the next number" is always
  // scoped to the current year, not all-time. Eastern time, matching
  // every other date calculation in this app.
  const currentYear = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(new Date())
  );

  let invoiceNumber: number;
  let invoiceYear: number;
  if (existingInvoice) {
    invoiceNumber = existingInvoice.invoice_number;
    invoiceYear = existingInvoice.invoice_year; // never changes once assigned, even if reused in a later calendar year
  } else {
    // Compute the next invoice number directly from what's already in the
    // table for THIS year, rather than a separate database sequence —
    // one less moving part that could silently get out of sync.
    const { data: maxRow, error: maxError } = await admin
      .from("invoices")
      .select("invoice_number")
      .eq("invoice_year", currentYear)
      .order("invoice_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (maxError) {
      console.error("Couldn't determine next invoice number:", maxError.message);
      return null;
    }
    invoiceNumber = (maxRow?.invoice_number || 1099) + 1;
    invoiceYear = currentYear;
  }

  const lineItems: InvoiceLineItem[] = hasLineItems
    ? orderItems!.map((it: any) => ({
        description: it.title,
        quantity: it.quantity || 1,
        lineTotalCents: (it.unit_price_cents || 0) * (it.quantity || 1),
        unitPriceCentsInclusive: it.unit_price_cents || 0
      }))
    : [{
        description: `${productLabel(order.product_type as ProductType)} — ${order.title}`,
        quantity: order.quantity || 1,
        lineTotalCents: order.price_cents || 0
      }];

  const contactInfo = await getInvoiceContactInfo(admin);
  const invoiceSettings = await getInvoiceSettings(admin);

  // The invoice's Due Date follows the pickup: the scheduled pickup
  // appointment while the order is still open (else the order's own
  // estimated date), and the real picked-up / delivered date on the final
  // invoice once the order is marked picked up.
  let invoiceDueDate: string | null = order.due_date || null;
  try {
    if (["picked_up", "completed"].includes(order.status)) {
      const { data: ev } = await admin
        .from("order_status_history").select("created_at").eq("order_id", order.id).eq("status", "picked_up")
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      invoiceDueDate = easternDateString(ev?.created_at ? new Date(ev.created_at) : new Date());
    } else {
      const { data: appt } = await admin
        .from("pickup_appointments").select("appointment_date").eq("order_id", order.id)
        .in("status", ["scheduled", "arrived"]).order("appointment_date", { ascending: false }).limit(1).maybeSingle();
      if (appt?.appointment_date) invoiceDueDate = appt.appointment_date;
    }
  } catch {
    // Keep the order's own due date if any lookup fails.
  }

  const { data: payData } = await admin.from("order_payments").select("amount_cents, method, reference").eq("order_id", order.id).order("paid_at", { ascending: true });
  const paymentRows = payData && payData.length > 0 ? payData : undefined;

  const pdfBuffer = await buildInvoicePdf({
    invoiceNumber,
    invoiceYear,
    invoiceDate: new Date(order.created_at),
    dueDate: invoiceDueDate,
    customerName: customer.full_name,
    customerEmail: customer.email,
    deliveryAddress: order.fulfillment_method === "delivery" && order.delivery_address ? String(order.delivery_address).trim() : null,
    lineItems,
    totalCents: order.price_cents || 0,
    paidCents: order.amount_paid_cents || 0,
    paymentMethod: order.payment_method || null,
    paymentReference: order.payment_reference || null,
    payments: paymentRows,
    contactPhone: contactInfo.phone,
    contactEmail: contactInfo.email,
    settings: invoiceSettings
  });

  const filename = `invoice-${invoiceYear}-${invoiceNumber}-${order.id}.pdf`;
  const { error: uploadError } = await admin.storage
    .from("invoices")
    .upload(filename, pdfBuffer, { contentType: "application/pdf", upsert: true });

  let pdfUrl: string | null = null;
  if (!uploadError) {
    const { data: publicUrlData } = admin.storage.from("invoices").getPublicUrl(filename);
    pdfUrl = publicUrlData.publicUrl;
  } else {
    console.error("Invoice storage upload failed:", uploadError.message);
  }

  const dueCents = (order.price_cents || 0) - (order.amount_paid_cents || 0);
  const paidInFull = dueCents <= 0;

  // Scoped by order_id, not invoice_number — since numbers now reset
  // every year, two different invoices from different years could
  // otherwise share the same number and both get updated by mistake.
  // Every order has at most one invoice, so order_id is always unique here.
  if (existingInvoice) {
    await admin.from("invoices").update({ pdf_url: pdfUrl, paid_in_full: paidInFull }).eq("order_id", order.id);
  } else {
    await admin.from("invoices").insert({
      order_id: order.id,
      invoice_number: invoiceNumber,
      invoice_year: invoiceYear,
      pdf_url: pdfUrl,
      paid_in_full: paidInFull
    });
  }

  return { pdfBuffer, invoiceNumber, invoiceYear, paidInFull };
}

export async function issueInvoiceForOrder(
  order: any,
  customer: { email: string; full_name: string; has_real_email?: boolean; notify_invoices?: boolean }
) {
  const admin = createAdminClient();

  const result = await generateInvoicePdfForOrder(order, customer);
  if (!result) return;
  const { pdfBuffer, invoiceNumber, invoiceYear, paidInFull } = result;

  // The invoice PDF is always generated and stored (so it's there for the
  // customer's account page or a manual download) even if we don't email
  // it — the preference only controls whether an email actually goes out.
  // The shop always gets its own copy of the final (paid in full) invoice,
  // regardless of the customer's email preferences.
  if (paidInFull) {
    try {
      await sendAdminFinalInvoiceCopy({
        customerName: customer.full_name,
        orderTitle: order.title,
        orderId: order.id,
        invoiceNumber,
        invoiceYear,
        pdfBuffer,
        forceDemo: !!order.is_demo
      });
    } catch (err) {
      console.error("Admin invoice copy failed to send:", err);
    }
  }

  if (shouldNotify(customer, "invoices")) {
    try {
      await sendInvoiceEmail({
        toEmail: customer.email,
        customerName: customer.full_name,
        orderTitle: order.title,
        paidInFull,
        invoiceNumber,
        invoiceYear,
        pdfBuffer
      });
      await admin.from("invoices").update({ sent_at: new Date().toISOString() }).eq("order_id", order.id);
    } catch (err) {
      console.error("Invoice email failed to send:", err);
    }
  }
}


// Redraws an order's existing invoice from the current order and payments
// (same invoice number, no emails, no stock or status changes). Used when a
// payment is edited so the saved PDF matches. Does nothing if the order has
// no invoice yet.
export async function regenerateInvoiceIfExists(orderId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data: inv } = await admin.from("invoices").select("id").eq("order_id", orderId).limit(1).maybeSingle();
  if (!inv) return false;
  const { data: order } = await admin.from("orders").select("*, profiles:customer_id(full_name, email)").eq("id", orderId).maybeSingle();
  if (!order) return false;
  const customer = (order as any).profiles || { full_name: "Customer" };
  const result = await generateInvoicePdfForOrder(order, customer, { skipStockCheck: true });
  return !!result;
}
