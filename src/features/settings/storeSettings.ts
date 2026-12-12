import { CURRENCY_CODE } from "../../lib/money";

export interface StoreSettings {
  shopName: string;
  tagline: string;
  logoDataUrl: string;
  phone: string;
  address: string;
  currency: string;
  invoiceFooter: string;
  receiptMessage: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  shopName: "كافيه المشروبات والبن",
  tagline: "إدارة الكافيه",
  logoDataUrl: "",
  phone: "",
  address: "",
  currency: CURRENCY_CODE,
  invoiceFooter: "شكرًا لتعاملكم معنا",
  receiptMessage: "شكرًا لزيارتكم — نتشرف بخدمتكم دائمًا"
};
