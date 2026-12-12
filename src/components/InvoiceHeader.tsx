import { LogoMark } from "./LogoMark";
import type { StoreSettings } from "../features/settings/storeSettings";

export function InvoiceHeader({
  settings,
  invoiceNumber
}: {
  settings: StoreSettings;
  invoiceNumber?: string;
}) {
  const shopName = settings.shopName.trim() || "كافيه المشروبات والبن";
  const phone = settings.phone.trim();
  const address = settings.address.trim();

  return (
    <header className="invoice-header">
      <div className="invoice-brand"><LogoMark settings={{ ...settings, shopName }} /></div>
      <div className="invoice-store-meta">
        {phone && <p><span>الهاتف:</span> <span dir="ltr">{phone}</span></p>}
        {address && <p><span>العنوان:</span> <span>{address}</span></p>}
      </div>
      {invoiceNumber && <div className="invoice-number"><span>رقم الفاتورة</span><strong>{invoiceNumber}</strong></div>}
    </header>
  );
}
