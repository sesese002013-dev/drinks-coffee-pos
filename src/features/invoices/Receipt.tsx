import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { InvoiceHeader } from "../../components/InvoiceHeader";
import { formatMoney } from "../../lib/money";
import type { StoreSettings } from "../settings/storeSettings";
import { formatInvoiceNumber, invoiceMoney, type Invoice } from "./types";

function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

export function Receipt({
  invoice,
  settings,
  title = "تم حفظ الفاتورة",
  onClose
}: {
  invoice: Invoice;
  settings: StoreSettings;
  title?: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("cafe-close-modals", onClose);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("cafe-close-modals", onClose);
    };
  }, [onClose]);

  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const amounts = invoiceMoney(invoice);

  return createPortal(
    <div className="receipt-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
      <div className="receipt-modal">
        <div className="receipt-toolbar">
          <strong id="receipt-title">
            <span className="receipt-check" aria-hidden="true">✓</span>
            {title}
          </strong>
          <button ref={closeRef} type="button" className="receipt-close" onClick={onClose} aria-label="إغلاق الإيصال">
            ✕
          </button>
        </div>

        <div className="receipt-paper">
          <InvoiceHeader settings={settings} invoiceNumber={formatInvoiceNumber(invoice.number)} />

          <div className="receipt-meta">
            <span><em>التاريخ</em>{formatDateTime(invoice.createdAt)}</span>
            <span><em>العميل</em>{invoice.customerName}</span>
          </div>

          <ul className="receipt-lines">
            {invoice.lines.map((line, index) => (
              <li key={`${invoice.id}-${index}`}>
                <div className="receipt-line-main">
                  <strong>{line.name}</strong>
                  <span className="receipt-line-total">{money(line.totalMinor)}</span>
                </div>
                <div className="receipt-line-sub">
                  {line.kind === "drink"
                    ? `${line.quantity} × ${money(line.unitPriceMinor)}`
                    : `${line.weightGrams} جرام × ${money(line.unitPriceMinor)} / كجم`}
                </div>
              </li>
            ))}
          </ul>

          <div className="receipt-total">
            <span>الإجمالي<small>{invoice.lines.length} صنف</small></span>
            <strong>{money(amounts.totalMinor)}</strong>
          </div>

          <div className="receipt-payment-breakdown">
            <div><span>المدفوع</span><strong>{money(amounts.paidMinor)}</strong></div>
            <div className={amounts.remainingMinor > 0 ? "due" : "settled"}><span>الباقي</span><strong>{money(amounts.remainingMinor)}</strong></div>
          </div>

          {settings.invoiceFooter && <p className="receipt-footer">{settings.invoiceFooter}</p>}
          {settings.receiptMessage && <p className="receipt-message">{settings.receiptMessage}</p>}
        </div>

        <div className="receipt-actions">
          <button type="button" className="primary-button" onClick={() => window.print()}>
            طباعة الإيصال
          </button>
          <button type="button" className="secondary-button" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
