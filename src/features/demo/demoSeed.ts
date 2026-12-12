import { db } from "../../db/db";
import { coffeePriceMinor } from "../../lib/money";
import { loadCatalog } from "../catalog/catalogRepo";
import { CUSTOMERS_META_KEY, CUSTOMER_TRANSACTIONS_META_KEY } from "../customers/customersRepo";
import { SUPPLIERS_META_KEY, SUPPLIER_TRANSACTIONS_META_KEY } from "../suppliers/suppliersRepo";
import {
  CASH_DRAWER_META_KEY,
  CASH_DRAWER_LAST_RECEIPT_META_KEY,
  CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY,
  CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY,
  type SimpleCashDrawerReceipt
} from "../cashDrawer/cashDrawerRepo";
import { DEFAULT_STORE_SETTINGS } from "../settings/storeSettings";
import type { Invoice, InvoiceLine } from "../invoices/types";

/**
 * معاينة تجريبية للعميل: تُفعّل فقط عند بناء التطبيق بـ VITE_DEMO_MODE=true.
 * تُزرع مرة واحدة فقط على قاعدة بيانات فارغة، ثم لا تمس أي بيانات ينشئها المستخدم لاحقًا.
 */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

const DEMO_SEED_KEY = "demo-preview-seed";
const DEMO_SEED_VERSION = "1";
const INVOICE_COUNTER_KEY = "invoice-counter";
const STORE_SETTINGS_ID = "store";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const DEMO_LOGO = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIj4KICA8cmVjdCB3aWR0aD0iNTEyIiBoZWlnaHQ9IjUxMiIgcng9Ijk2IiBmaWxsPSIjM2YyYTFkIi8+CiAgPGVsbGlwc2UgY3g9IjI0MCIgY3k9IjIxNiIgcng9IjExMiIgcnk9IjI0IiBmaWxsPSIjZThjMjdhIi8+CiAgPHBhdGggZD0iTTEyOCAyMTZoMjI0djEwNGE5NiA5NiAwIDAgMS05NiA5NmgtMzJhOTYgOTYgMCAwIDEtOTYtOTZ6IiBmaWxsPSIjZjNlMmM3Ii8+CiAgPHBhdGggZD0iTTM1MiAyNDBoMjRhNTIgNTIgMCAwIDEgMCAxMDRoLTI0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmM2UyYzciIHN0cm9rZS13aWR0aD0iMjYiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgogIDxwYXRoIGQ9Ik0xODQgMTYwYy0xNC0xOCAxNC0zMCAwLTUyTTIzMiAxNjBjLTE0LTE4IDE0LTMwIDAtNTJNMjgwIDE2MGMtMTQtMTggMTQtMzAgMC01MiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZThjMjdhIiBzdHJva2Utd2lkdGg9IjE1IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPC9zdmc+";

interface ComponentSeed {
  inventoryItemId: string;
  name: string;
  quantity: number;
  unit: string;
}

function drinkLine(name: string, quantity: number, unitPriceMinor: number, components: ComponentSeed[]): InvoiceLine {
  return { kind: "drink", name, quantity, weightGrams: 0, unitPriceMinor, totalMinor: unitPriceMinor * quantity, components };
}

function coffeeLine(name: string, grams: number, pricePerKiloMinor: number, item: ComponentSeed): InvoiceLine {
  return {
    kind: "coffee_weight",
    name,
    quantity: 0,
    weightGrams: grams,
    unitPriceMinor: pricePerKiloMinor,
    totalMinor: coffeePriceMinor(pricePerKiloMinor, grams),
    components: [item]
  };
}

function invoiceNumberLabel(number: number): string {
  return String(number).padStart(4, "0");
}

export async function seedDemoPreviewOnce(): Promise<void> {
  if (!DEMO_MODE) return;

  // نضمن وجود المنتجات والمخزون أولًا حتى تكون الفواتير التجريبية قابلة للتعديل والحذف.
  await loadCatalog();

  const now = Date.now();
  const stamp = (minutesAgo: number) => now - minutesAgo * MINUTE;

  const linesByInvoice: InvoiceLine[][] = [
    [
      drinkLine("قهوة سادة", 2, 500, [
        { inventoryItemId: "coffee", name: "بن", quantity: 36, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 2, unit: "piece" }
      ]),
      drinkLine("شاي", 1, 300, [
        { inventoryItemId: "tea", name: "شاي", quantity: 3, unit: "g" },
        { inventoryItemId: "sugar", name: "سكر", quantity: 8, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 1, unit: "piece" }
      ])
    ],
    [
      drinkLine("قهوة بسكر", 1, 600, [
        { inventoryItemId: "coffee", name: "بن", quantity: 18, unit: "g" },
        { inventoryItemId: "sugar", name: "سكر", quantity: 10, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 1, unit: "piece" }
      ]),
      drinkLine("قهوة باردة", 1, 750, [
        { inventoryItemId: "coffee", name: "بن", quantity: 18, unit: "g" },
        { inventoryItemId: "sugar", name: "سكر", quantity: 12, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 1, unit: "piece" }
      ])
    ],
    [
      coffeeLine("بن إثيوبيا", 250, 12000, { inventoryItemId: "coffee-ethiopia", name: "بن إثيوبيا", quantity: 250, unit: "g" })
    ],
    [
      drinkLine("قهوة سادة", 3, 500, [
        { inventoryItemId: "coffee", name: "بن", quantity: 54, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 3, unit: "piece" }
      ]),
      drinkLine("قهوة سكر كثير", 2, 650, [
        { inventoryItemId: "coffee", name: "بن", quantity: 36, unit: "g" },
        { inventoryItemId: "sugar", name: "سكر", quantity: 36, unit: "g" },
        { inventoryItemId: "paper-cup", name: "كوب ورقي", quantity: 2, unit: "piece" }
      ])
    ]
  ];

  const invoiceSpecs = [
    { id: "demo-invoice-1", customerId: "walk_in", customerName: "عميل نقدي", channel: "cash", paidMinor: 1300, minutesAgo: 240 },
    { id: "demo-invoice-2", customerId: "demo-cust-ahmed", customerName: "أحمد محمود", channel: "cash", paidMinor: 500, minutesAgo: 180 },
    { id: "demo-invoice-3", customerId: "demo-cust-mona", customerName: "منى خالد", channel: "vodafone_cash", paidMinor: 3000, minutesAgo: 120 },
    { id: "demo-invoice-4", customerId: "demo-cust-elnada", customerName: "شركة الندى للضيافة", channel: "cash", paidMinor: 0, minutesAgo: 90 }
  ];

  const invoices: Invoice[] = invoiceSpecs.map((spec, index) => {
    const lines = linesByInvoice[index];
    const totalMinor = lines.reduce((sum, line) => sum + line.totalMinor, 0);
    const paidMinor = Math.min(spec.paidMinor, totalMinor);
    return {
      id: spec.id,
      number: index + 1,
      createdAt: stamp(spec.minutesAgo),
      customerId: spec.customerId,
      customerName: spec.customerName,
      currency: DEFAULT_STORE_SETTINGS.currency,
      createdByName: "مدير الكافيه",
      lines,
      totalMinor,
      paidMinor,
      remainingMinor: totalMinor - paidMinor,
      paymentChannel: spec.channel
    };
  });

  const customerTransactions = invoices.flatMap((invoice) => {
    const registered: Record<string, string> = {
      "demo-invoice-2": "demo-cust-ahmed",
      "demo-invoice-3": "demo-cust-mona",
      "demo-invoice-4": "demo-cust-elnada"
    };
    const customerId = registered[invoice.id];
    if (!customerId) return [];
    const rows: Record<string, unknown>[] = [{
      id: `demo-ctx-${invoice.id}-charge`,
      customerId,
      kind: "charge",
      amountMinor: invoice.totalMinor,
      createdAt: invoice.createdAt,
      note: `فاتورة بيع رقم ${invoiceNumberLabel(invoice.number)}`,
      invoiceId: invoice.id,
      createdByName: "مدير الكافيه",
      source: "invoice-pos"
    }];
    if ((invoice.paidMinor ?? 0) > 0) {
      rows.push({
        id: `demo-ctx-${invoice.id}-payment`,
        customerId,
        kind: "payment",
        amountMinor: invoice.paidMinor,
        createdAt: invoice.createdAt + 1000,
        note: `مدفوع فاتورة بيع رقم ${invoiceNumberLabel(invoice.number)}`,
        invoiceId: invoice.id,
        createdByName: "مدير الكافيه",
        source: "invoice-pos"
      });
    }
    return rows;
  });

  const demoCustomers = [
    { id: "demo-cust-ahmed", name: "أحمد محمود", phone: "01012345678", address: "مدينة نصر، القاهرة", note: "عميل دائم", createdAt: now - 30 * DAY, updatedAt: now },
    { id: "demo-cust-mona", name: "منى خالد", phone: "01198765432", address: "المعادي، القاهرة", note: "", createdAt: now - 21 * DAY, updatedAt: now },
    { id: "demo-cust-elnada", name: "شركة الندى للضيافة", phone: "01055556666", address: "التجمع الخامس، القاهرة", note: "حساب آجل", createdAt: now - 14 * DAY, updatedAt: now }
  ];

  const demoSuppliers = [
    { id: "demo-sup-coffee", name: "مورد البن العربي", phone: "01233445566", address: "الجيزة", note: "بن وتوابل", createdAt: now - 40 * DAY, updatedAt: now },
    { id: "demo-sup-cups", name: "شركة الأكواب والتغليف", phone: "01555667788", address: "القاهرة", note: "", createdAt: now - 25 * DAY, updatedAt: now },
    { id: "demo-sup-dairy", name: "مورد الألبان", phone: "01099887766", address: "الإسكندرية", note: "توريد يومي", createdAt: now - 10 * DAY, updatedAt: now }
  ];

  const supplierTransactions = [
    { id: "demo-stx-1", supplierId: "demo-sup-coffee", kind: "charge", amountMinor: 12000, createdAt: now - 5 * DAY, note: "توريد بن إثيوبيا 1 كجم" },
    { id: "demo-stx-2", supplierId: "demo-sup-coffee", kind: "payment", amountMinor: 5000, createdAt: now - 2 * DAY, note: "دفعة نقدية" },
    { id: "demo-stx-3", supplierId: "demo-sup-cups", kind: "charge", amountMinor: 800, createdAt: now - 4 * DAY, note: "أكواب ورقية" },
    { id: "demo-stx-4", supplierId: "demo-sup-cups", kind: "payment", amountMinor: 800, createdAt: now - 1 * DAY, note: "سداد كامل" },
    { id: "demo-stx-5", supplierId: "demo-sup-dairy", kind: "charge", amountMinor: 450, createdAt: now - 3 * DAY, note: "توريد ألبان" }
  ];

  await db.transaction("rw", db.storeSettings, db.invoices, db.inventoryItems, db.appMeta, async () => {
    const flag = await db.appMeta.get(DEMO_SEED_KEY);
    if (flag?.value === DEMO_SEED_VERSION) return;

    const invoiceCount = await db.invoices.count();
    const existingCustomers = await db.appMeta.get(CUSTOMERS_META_KEY);
    const existingSuppliers = await db.appMeta.get(SUPPLIERS_META_KEY);

    // أي بيانات موجودة مسبقًا تعني أن هذا ليس أول فتح: لا نكتب فوقها، ونكتفي بوسم المعاينة.
    if (invoiceCount > 0 || existingCustomers?.value || existingSuppliers?.value) {
      await db.appMeta.put({ id: DEMO_SEED_KEY, value: DEMO_SEED_VERSION });
      return;
    }

    const savedSettings = await db.storeSettings.get(STORE_SETTINGS_ID);
    if (!savedSettings) {
      await db.storeSettings.put({
        id: STORE_SETTINGS_ID,
        ...DEFAULT_STORE_SETTINGS,
        shopName: "كافيه المشروبات والبن",
        tagline: "قهوة مختصة ومشروبات طازجة",
        logoDataUrl: DEMO_LOGO,
        phone: "0100 123 4567",
        address: "14 شارع النيل، القاهرة"
      });
    }

    await db.invoices.bulkPut(invoices);
    await db.appMeta.put({ id: INVOICE_COUNTER_KEY, value: String(invoices.length) });

    for (const invoice of invoices) {
      for (const line of invoice.lines) {
        for (const component of line.components) {
          const item = await db.inventoryItems.get(component.inventoryItemId);
          if (!item) continue;
          await db.inventoryItems.update(item.id, {
            stockQuantity: Math.max(0, item.stockQuantity - component.quantity),
            updatedAt: now
          });
        }
      }
    }

    await db.appMeta.put({ id: CUSTOMERS_META_KEY, value: JSON.stringify(demoCustomers) });
    await db.appMeta.put({ id: CUSTOMER_TRANSACTIONS_META_KEY, value: JSON.stringify(customerTransactions) });
    await db.appMeta.put({ id: SUPPLIERS_META_KEY, value: JSON.stringify(demoSuppliers) });
    await db.appMeta.put({ id: SUPPLIER_TRANSACTIONS_META_KEY, value: JSON.stringify(supplierTransactions) });

    const cash = invoices.reduce((sum, invoice) => sum + (invoice.paymentChannel === "cash" ? invoice.paidMinor ?? 0 : 0), 0);
    const vodafone = invoices.reduce((sum, invoice) => sum + (invoice.paymentChannel === "vodafone_cash" ? invoice.paidMinor ?? 0 : 0), 0);
    const insta = invoices.reduce((sum, invoice) => sum + (invoice.paymentChannel === "insta_pay" ? invoice.paidMinor ?? 0 : 0), 0);
    const other = invoices.reduce((sum, invoice) => sum + (invoice.paidMinor ?? 0) - (invoice.paymentChannel === "cash" || invoice.paymentChannel === "vodafone_cash" || invoice.paymentChannel === "insta_pay" ? invoice.paidMinor ?? 0 : 0), 0);
    const transfers = vodafone + insta + other;
    const total = cash + transfers;

    const drawerReceipt: SimpleCashDrawerReceipt = {
      id: "demo-drawer-receipt-1",
      confirmedAt: stamp(30),
      confirmedByUserId: "demo-manager",
      confirmedByName: "مدير الكافيه",
      confirmedByUsername: "manager",
      confirmedByRole: "manager",
      channels: [
        { id: "cash", label: "النقدي في الدرج", recordedMinor: cash, actualMinor: cash, differenceMinor: 0, matchStatus: "matched" },
        { id: "transfers", label: "التحويلات", recordedMinor: transfers, actualMinor: transfers, differenceMinor: 0, matchStatus: "matched" }
      ],
      totalRecordedMinor: total,
      totalActualMinor: total,
      totalDifferenceMinor: 0,
      matchStatus: "matched",
      note: "استلام الدرج نهاية الوردية (بيانات تجريبية)",
      transfersDetail: { vodafoneCashRecordedMinor: vodafone, instaPayRecordedMinor: insta, otherRecordedMinor: other, recordedMinor: transfers }
    };

    if (!(await db.appMeta.get(CASH_DRAWER_META_KEY))) {
      await db.appMeta.put({ id: CASH_DRAWER_META_KEY, value: JSON.stringify({ cash, vodafone_cash: vodafone, insta_pay: insta, other }) });
    }
    if (!(await db.appMeta.get(CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY))) {
      await db.appMeta.put({ id: CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY, value: JSON.stringify([drawerReceipt]) });
      await db.appMeta.put({ id: CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY, value: JSON.stringify(drawerReceipt) });
      await db.appMeta.put({ id: CASH_DRAWER_LAST_RECEIPT_META_KEY, value: JSON.stringify(drawerReceipt) });
    }

    await db.appMeta.put({ id: DEMO_SEED_KEY, value: DEMO_SEED_VERSION });
  });
}
