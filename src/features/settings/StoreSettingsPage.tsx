import { useEffect, useState, type FormEvent } from "react";
import DeveloperCredit from "../../components/DeveloperCredit";
import LocalFileBackupCard from "../backup/LocalFileBackupCard";
import { APP_VERSION } from "../../lib/version";
import { InvoiceHeader } from "../../components/InvoiceHeader";
import { LogoMark } from "../../components/LogoMark";
import { CURRENCY_CODE, CURRENCY_OPTIONS, isSupportedCurrency } from "../../lib/money";
import { canManageStoreSettings, type UserRole } from "../../app/permissions";
import type { StoreSettings } from "./storeSettings";

const MAX_LOGO_BYTES = 1_500_000;
const LOGO_ACCEPT = "image/png,image/jpeg,image/webp";
const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الشعار"));
    reader.readAsDataURL(file);
  });
}

export default function StoreSettingsPage({
  settings,
  onSave,
  role = "manager"
}: {
  settings: StoreSettings;
  onSave: (settings: StoreSettings) => Promise<void>;
  role?: UserRole;
}) {
  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  if (!canManageStoreSettings(role)) {
    return (
      <section className="placeholder-page" aria-labelledby="store-settings-forbidden">
        <h2 id="store-settings-forbidden">إعدادات الكافيه</h2>
        <p>هذه الصفحة مخصصة للمدير.</p>
      </section>
    );
  }

  function updateField<K extends keyof StoreSettings>(field: K, value: StoreSettings[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setStatus("");
    setError("");
  }

  async function handleLogoChange(file: File | undefined) {
    if (!file) return;
    setError("");
    setStatus("");

    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setError("صيغة الشعار غير مدعومة. اختر PNG أو JPG أو WEBP.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("حجم الشعار يجب ألا يتجاوز 1.5 ميجابايت.");
      return;
    }

    try {
      const logoDataUrl = await readFileAsDataUrl(file);
      updateField("logoDataUrl", logoDataUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر رفع الشعار");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");

    const nextSettings: StoreSettings = {
      ...draft,
      shopName: draft.shopName.trim(),
      phone: draft.phone.trim(),
      address: draft.address.trim(),
      currency: draft.currency || CURRENCY_CODE,
      invoiceFooter: draft.invoiceFooter.trim(),
      receiptMessage: draft.receiptMessage.trim()
    };

    if (!nextSettings.shopName) {
      setError("اسم المحل مطلوب.");
      return;
    }
    if (!isSupportedCurrency(nextSettings.currency)) {
      setError("اختر عملة صالحة.");
      return;
    }

    setSaving(true);
    try {
      await onSave(nextSettings);
      setDraft(nextSettings);
      setStatus("تم حفظ إعدادات الكافيه.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ الإعدادات");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="store-settings-page" aria-labelledby="store-settings-title">
      <div className="page-heading">
        <div>
          <span className="role-badge">للمدير</span>
          <h2 id="store-settings-title">إعدادات الكافيه</h2>
          <p>خصّص بيانات الكافيه ورأس الفاتورة والإيصال دون تعديل الكود.</p>
        </div>
      </div>

      <div className="settings-layout">
        <form className="settings-form" onSubmit={handleSubmit}>
          <section className="settings-group" aria-labelledby="group-identity">
            <div className="group-heading">
              <h3 id="group-identity">هوية الكافيه</h3>
              <p>الاسم والسطر التعريفي والشعار كما تظهر في الواجهة ورأس الفاتورة.</p>
            </div>
            <label htmlFor="shop-name">اسم الكافيه</label>
          <input
            id="shop-name"
            value={draft.shopName}
            onChange={(event) => updateField("shopName", event.target.value)}
            maxLength={120}
            required
            autoComplete="organization"
          />

          <label htmlFor="shop-tagline">سطر تحت الاسم</label>
          <input
            id="shop-tagline"
            value={draft.tagline}
            onChange={(event) => updateField("tagline", event.target.value)}
            maxLength={80}
            placeholder="مثال: إدارة مصطفى محمود"
          />
          <small className="field-help">يظهر تحت اسم الكافيه في الهيدر والفاتورة، مثل اسم صاحب المكان أو الإدارة.</small>

          <label htmlFor="shop-logo">شعار الكافيه</label>
          <div className="logo-upload-box">
            <LogoMark settings={draft} compact />
            <div className="logo-upload-actions">
              <label className="file-trigger" htmlFor="shop-logo">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 16V4M7.5 8.5 12 4l4.5 4.5" />
                  <path d="M5 15.5v3A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-3" />
                </svg>
                <span>{draft.logoDataUrl ? "تغيير الشعار" : "اختيار صورة"}</span>
                <input
                  id="shop-logo"
                  className="file-input"
                  type="file"
                  accept={LOGO_ACCEPT}
                  onChange={(event) => {
                    void handleLogoChange(event.currentTarget.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
              <small>PNG أو JPG أو WEBP — بحد أقصى 1.5 ميجابايت.</small>
              {draft.logoDataUrl && (
                <button type="button" className="secondary-button" onClick={() => updateField("logoDataUrl", "")}>
                  إزالة الشعار
                </button>
              )}
            </div>
          </div>

          </section>

          <section className="settings-group" aria-labelledby="group-contact">
            <div className="group-heading">
              <h3 id="group-contact">بيانات التواصل</h3>
              <p>تظهر في رأس الفاتورة ليتواصل معك العميل عند الحاجة.</p>
            </div>
            <label htmlFor="shop-phone">رقم الهاتف</label>
          <input
            id="shop-phone"
            type="tel"
            inputMode="tel"
            dir="ltr"
            value={draft.phone}
            onChange={(event) => updateField("phone", event.target.value)}
            maxLength={50}
            autoComplete="tel"
          />

          <label htmlFor="shop-address">العنوان <span className="optional">(اختياري)</span></label>
          <textarea
            id="shop-address"
            value={draft.address}
            onChange={(event) => updateField("address", event.target.value)}
            maxLength={300}
            rows={3}
            autoComplete="street-address"
          />

          </section>

          <section className="settings-group" aria-labelledby="group-invoice">
            <div className="group-heading">
              <h3 id="group-invoice">العملة والفاتورة</h3>
              <p>العملة الافتراضية جنيه مصري (EGP)، ويمكن تغييرها وحفظها.</p>
            </div>
            <label htmlFor="shop-currency">العملة</label>
            <select
              id="shop-currency"
              className="currency-select"
              value={draft.currency || CURRENCY_CODE}
              onChange={(event) => updateField("currency", event.target.value)}
              dir="rtl"
            >
              {CURRENCY_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label} ({option.code})
                </option>
              ))}
            </select>
            <small className="field-help">تُطبَّق العملة على الأسعار والفواتير والتقارير بعد الحفظ.</small>

          <label htmlFor="invoice-footer">نص أسفل الفاتورة</label>
          <textarea
            id="invoice-footer"
            value={draft.invoiceFooter}
            onChange={(event) => updateField("invoiceFooter", event.target.value)}
            maxLength={500}
            rows={3}
          />

          <label htmlFor="receipt-message">رسالة الإيصال</label>
          <textarea
            id="receipt-message"
            value={draft.receiptMessage}
            onChange={(event) => updateField("receiptMessage", event.target.value)}
            maxLength={500}
            rows={3}
          />

          </section>

          {error && <p className="form-error" role="alert">{error}</p>}
          {status && <p className="form-success" role="status">{status}</p>}

          <div className="settings-actions">
            <button id="save-store-settings" type="submit" className="primary-button save-settings-button" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ إعدادات الكافيه"}
            </button>
            <p className="build-note">الإصدار {APP_VERSION}</p>
          </div>
        </form>

        <section className="invoice-preview-card" aria-labelledby="invoice-preview-title">
          <div className="preview-heading">
            <h3 id="invoice-preview-title">معاينة الفاتورة والإيصال</h3>
            <span className="preview-chip">معاينة حية</span>
          </div>
          <div className="invoice-preview-paper">
            <InvoiceHeader settings={draft} invoiceNumber="0001" />
            <div className="invoice-preview-lines">
              <div><span>مشروب سادة</span><strong>1</strong><span>5.00</span></div>
              <div><span>بن بالوزن</span><strong>250 جرام</strong><span>3.00</span></div>
            </div>
            <div className="invoice-preview-total"><span>الإجمالي</span><strong>8.00</strong></div>
            {draft.invoiceFooter && <p className="invoice-footer-text">{draft.invoiceFooter}</p>}
            {draft.receiptMessage && <p className="receipt-message-text">{draft.receiptMessage}</p>}
          </div>
        </section>
      </div>

      <LocalFileBackupCard />

      <section className="about-card" aria-labelledby="about-title">
        <div>
          <h3 id="about-title">حول التطبيق</h3>
          <p>كاشير ومخزون عربي لمحل مشروبات وبن، يعمل محليًا ويحفظ البيانات على هذا الجهاز.</p>
        </div>
        <DeveloperCredit />
      </section>
    </section>
  );
}
