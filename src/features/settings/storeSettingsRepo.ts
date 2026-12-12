import { db } from "../../db/db";
import { CURRENCY_CODE, isSupportedCurrency, normalizeCurrencyCode } from "../../lib/money";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { DEFAULT_STORE_SETTINGS, type StoreSettings } from "./storeSettings";

const STORE_SETTINGS_ID = "store";

function cleanSavedSettings(saved: Partial<StoreSettings> | undefined): StoreSettings {
  if (!saved) return { ...DEFAULT_STORE_SETTINGS };

  return {
    shopName: typeof saved.shopName === "string" ? saved.shopName : DEFAULT_STORE_SETTINGS.shopName,
    tagline: typeof saved.tagline === "string" ? saved.tagline : DEFAULT_STORE_SETTINGS.tagline,
    logoDataUrl: typeof saved.logoDataUrl === "string" ? saved.logoDataUrl : "",
    phone: typeof saved.phone === "string" ? saved.phone : "",
    address: typeof saved.address === "string" ? saved.address : "",
    // الافتراضي EGP للمفقود/غير الصالح؛ الاختيار المحفوظ الصالح يبقى.
    currency:
      typeof saved.currency === "string" && isSupportedCurrency(saved.currency)
        ? normalizeCurrencyCode(saved.currency)
        : CURRENCY_CODE,
    invoiceFooter: typeof saved.invoiceFooter === "string" ? saved.invoiceFooter : DEFAULT_STORE_SETTINGS.invoiceFooter,
    receiptMessage: typeof saved.receiptMessage === "string" ? saved.receiptMessage : DEFAULT_STORE_SETTINGS.receiptMessage
  };
}

export async function loadStoreSettings(): Promise<StoreSettings> {
  const saved = await db.storeSettings.get(STORE_SETTINGS_ID);
  if (!saved) return { ...DEFAULT_STORE_SETTINGS };

  const { id: _id, ...settings } = saved;
  return cleanSavedSettings(settings);
}

export async function saveStoreSettings(settings: StoreSettings): Promise<void> {
  const clean = cleanSavedSettings(settings);
  const shopName = clean.shopName.trim();

  if (!shopName) throw new Error("اسم الكافيه مطلوب");

  await db.storeSettings.put({
    id: STORE_SETTINGS_ID,
    ...clean,
    shopName,
    tagline: clean.tagline.trim(),
    currency:
      typeof clean.currency === "string" && isSupportedCurrency(clean.currency)
        ? normalizeCurrencyCode(clean.currency)
        : CURRENCY_CODE
  });
  await logAudit("settings", "حدّث إعدادات الكافيه والفاتورة");
  await markLocalChange();
}
