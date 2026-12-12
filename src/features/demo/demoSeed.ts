import { db } from "../../db/db";
import { DEFAULT_STORE_SETTINGS, type StoreSettings } from "../settings/storeSettings";
import { CUSTOMERS_META_KEY, CUSTOMER_TRANSACTIONS_META_KEY, type Customer, type CustomerTransaction } from "../customers/customersRepo";
import { SUPPLIERS_META_KEY, SUPPLIER_TRANSACTIONS_META_KEY, type Supplier, type SupplierTransaction } from "../suppliers/suppliersRepo";
import {
  CASH_DRAWER_META_KEY,
  CASH_DRAWER_LAST_RECEIPT_META_KEY,
  CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY,
  CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY,
  type SimpleCashDrawerReceipt
} from "../cashDrawer/cashDrawerRepo";
import type { InventoryItem, StoredCoffeeWeightProduct, StoredDrinkProduct } from "../catalog/types";
import type { Invoice } from "../invoices/types";
import { DEFAULT_EXPENSE_CATEGORY_NAMES, EXPENSE_CATEGORIES_META_KEY, EXPENSES_META_KEY } from "../expenses/expensesRepo";
import type { Expense, ExpenseCategory } from "../expenses/types";

/**
 * معاينة تجريبية للعميل: تُفعّل فقط عند بناء التطبيق بـ VITE_DEMO_MODE=true.
 * لقطة البيانات تُحقن وقت البناء من demoSeedSnapshot.json في وضع المعاينة فقط،
 * ولا تصل إلى حزمة الإنتاج العادي إطلاقًا.
 */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

const DEMO_SEED_KEY = "demo-preview-seed";
const DEMO_SEED_VERSION = "3";
const INVOICE_COUNTER_KEY = "invoice-counter";
const CATALOG_SEED_KEY = "catalog-seed";
const STORE_SETTINGS_ID = "store";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface DemoSnapshot {
  settings: StoreSettings & { id: string };
  inventory: InventoryItem[];
  drinks: StoredDrinkProduct[];
  coffees: StoredCoffeeWeightProduct[];
  invoices: Invoice[];
  customers: Customer[];
  customerTransactions: CustomerTransaction[];
  invoiceCounter: number;
}

const DEMO_SUPPLIERS: Supplier[] = [
  { id: "demo-sup-coffee", name: "مورد البن العربي", phone: "01233445566", address: "الجيزة", note: "بن وتوابل", createdAt: 0, updatedAt: 0 },
  { id: "demo-sup-cups", name: "شركة الأكواب والتغليف", phone: "01555667788", address: "القاهرة", note: "", createdAt: 0, updatedAt: 0 },
  { id: "demo-sup-dairy", name: "مورد الألبان", phone: "01099887766", address: "الإسكندرية", note: "توريد يومي", createdAt: 0, updatedAt: 0 }
];

function supplierTransactions(now: number): SupplierTransaction[] {
  return [
    { id: "demo-stx-1", supplierId: "demo-sup-coffee", kind: "charge", amountMinor: 12000, createdAt: now - 5 * DAY, note: "توريد بن إثيوبيا 1 كجم" },
    { id: "demo-stx-2", supplierId: "demo-sup-coffee", kind: "payment", amountMinor: 5000, createdAt: now - 2 * DAY, note: "دفعة نقدية" },
    { id: "demo-stx-3", supplierId: "demo-sup-cups", kind: "charge", amountMinor: 800, createdAt: now - 4 * DAY, note: "أكواب ورقية" },
    { id: "demo-stx-4", supplierId: "demo-sup-cups", kind: "payment", amountMinor: 800, createdAt: now - 1 * DAY, note: "سداد كامل" },
    { id: "demo-stx-5", supplierId: "demo-sup-dairy", kind: "charge", amountMinor: 450, createdAt: now - 3 * DAY, note: "توريد ألبان" }
  ];
}

function invoicePaidMinor(invoice: Invoice): number {
  if (typeof invoice.paidMinor === "number") return Math.max(0, invoice.paidMinor);
  if (typeof invoice.remainingMinor === "number") return Math.max(0, invoice.totalMinor - invoice.remainingMinor);
  return invoice.totalMinor;
}

function channelOf(invoice: Invoice): "cash" | "vodafone_cash" | "insta_pay" | "other" {
  const channel = invoice.paymentChannel;
  if (channel === "cash" || channel === "vodafone_cash" || channel === "insta_pay" || channel === "other") return channel;
  return "cash";
}

function buildDrawerReceipt(invoices: Invoice[], now: number): { receipt: SimpleCashDrawerReceipt; recorded: Record<string, number> } {
  const recorded = { cash: 0, vodafone_cash: 0, insta_pay: 0, other: 0 };
  for (const invoice of invoices) recorded[channelOf(invoice)] += invoicePaidMinor(invoice);
  const transfers = recorded.vodafone_cash + recorded.insta_pay + recorded.other;
  const total = recorded.cash + transfers;
  const receipt: SimpleCashDrawerReceipt = {
    id: "demo-drawer-receipt-1",
    confirmedAt: now - 30 * MINUTE,
    confirmedByUserId: "demo-manager",
    confirmedByName: "المدير",
    confirmedByUsername: "manager",
    confirmedByRole: "manager",
    channels: [
      { id: "cash", label: "النقدي في الدرج", recordedMinor: recorded.cash, actualMinor: recorded.cash, differenceMinor: 0, matchStatus: "matched" },
      { id: "transfers", label: "التحويلات", recordedMinor: transfers, actualMinor: transfers, differenceMinor: 0, matchStatus: "matched" }
    ],
    totalRecordedMinor: total,
    totalActualMinor: total,
    totalDifferenceMinor: 0,
    matchStatus: "matched",
    note: "استلام الدرج نهاية الوردية (بيانات معاينة)",
    transfersDetail: {
      vodafoneCashRecordedMinor: recorded.vodafone_cash,
      instaPayRecordedMinor: recorded.insta_pay,
      otherRecordedMinor: recorded.other,
      recordedMinor: transfers
    }
  };
  return { receipt, recorded };
}

export async function seedDemoPreviewOnce(): Promise<void> {
  if (!DEMO_MODE) return;
  const snapshot = __DEMO_SNAPSHOT__ as DemoSnapshot | null;
  if (!snapshot) return;

  if ((await db.appMeta.get(DEMO_SEED_KEY))?.value === DEMO_SEED_VERSION) return;

  const now = Date.now();
  const { receipt, recorded } = buildDrawerReceipt(snapshot.invoices, now);
  const suppliers = DEMO_SUPPLIERS.map((supplier, index) => ({
    ...supplier,
    createdAt: now - (30 - index * 8) * DAY,
    updatedAt: now
  }));
  const supplierLedger = supplierTransactions(now);

  const expenseCategories: ExpenseCategory[] = DEFAULT_EXPENSE_CATEGORY_NAMES.map((name, index) => ({
    id: `expense-cat-${index + 1}`,
    name,
    active: true,
    createdAt: now,
    updatedAt: now
  }));
  const categoryId = (name: string) => expenseCategories.find((category) => category.name === name)?.id ?? expenseCategories[0].id;
  const demoExpenses: Expense[] = [
    { id: "demo-expense-1", categoryId: categoryId("إيجار"), categoryName: "إيجار", amountMinor: 500000, spentAt: now - 20 * DAY, source: "safe", note: "إيجار المحل الشهري", createdByName: "المدير", createdAt: now - 20 * DAY },
    { id: "demo-expense-2", categoryId: categoryId("كهرباء"), categoryName: "كهرباء", amountMinor: 120000, spentAt: now - 12 * DAY, source: "safe", note: "فاتورة الكهرباء", createdByName: "المدير", createdAt: now - 12 * DAY },
    { id: "demo-expense-3", categoryId: categoryId("خامات"), categoryName: "خامات", amountMinor: 85000, spentAt: now - 5 * DAY, source: "drawer", note: "شراء أكواب وسكر", createdByName: "المدير", createdAt: now - 5 * DAY },
    { id: "demo-expense-4", categoryId: categoryId("نظافة"), categoryName: "نظافة", amountMinor: 15000, spentAt: now - 2 * DAY, source: "drawer", note: "مستلزمات نظافة", createdByName: "المدير", createdAt: now - 2 * DAY },
    { id: "demo-expense-5", categoryId: categoryId("رواتب"), categoryName: "رواتب", amountMinor: 300000, spentAt: now - 8 * DAY, source: "safe", note: "رواتب الفريق", createdByName: "المدير", createdAt: now - 8 * DAY },
    { id: "demo-expense-6", categoryId: categoryId("متفرقات"), categoryName: "متفرقات", amountMinor: 2500, spentAt: now, source: "drawer", note: "مصاريف صغيرة", createdByName: "المدير", createdAt: now }
  ];

  await db.transaction(
    "rw",
    [db.storeSettings, db.inventoryItems, db.drinkProducts, db.coffeeWeightProducts, db.invoices, db.appMeta],
    async () => {
      if ((await db.appMeta.get(DEMO_SEED_KEY))?.value === DEMO_SEED_VERSION) return;

      const [invoiceCount, inventoryCount, drinkCount, settingsRow, customersRow, suppliersRow] = await Promise.all([
        db.invoices.count(),
        db.inventoryItems.count(),
        db.drinkProducts.count(),
        db.storeSettings.get(STORE_SETTINGS_ID),
        db.appMeta.get(CUSTOMERS_META_KEY),
        db.appMeta.get(SUPPLIERS_META_KEY)
      ]);

      // أي بيانات موجودة مسبقًا تعني أن هذا ليس أول فتح: لا نكتب فوقها، ونكتفي بوسم المعاينة.
      if (invoiceCount > 0 || inventoryCount > 0 || drinkCount > 0 || settingsRow || customersRow?.value || suppliersRow?.value) {
        await db.appMeta.put({ id: DEMO_SEED_KEY, value: DEMO_SEED_VERSION });
        return;
      }

      await db.storeSettings.put({ ...snapshot.settings, id: STORE_SETTINGS_ID });
      await db.inventoryItems.bulkPut(snapshot.inventory);
      await db.drinkProducts.bulkPut(snapshot.drinks);
      await db.coffeeWeightProducts.bulkPut(snapshot.coffees);
      await db.invoices.bulkPut(snapshot.invoices);

      await db.appMeta.put({ id: CATALOG_SEED_KEY, value: "1" });
      await db.appMeta.put({ id: INVOICE_COUNTER_KEY, value: String(snapshot.invoiceCounter) });
      await db.appMeta.put({ id: CUSTOMERS_META_KEY, value: JSON.stringify(snapshot.customers) });
      await db.appMeta.put({ id: CUSTOMER_TRANSACTIONS_META_KEY, value: JSON.stringify(snapshot.customerTransactions) });
      await db.appMeta.put({ id: SUPPLIERS_META_KEY, value: JSON.stringify(suppliers) });
      await db.appMeta.put({ id: SUPPLIER_TRANSACTIONS_META_KEY, value: JSON.stringify(supplierLedger) });

      await db.appMeta.put({ id: EXPENSE_CATEGORIES_META_KEY, value: JSON.stringify(expenseCategories) });
      await db.appMeta.put({ id: EXPENSES_META_KEY, value: JSON.stringify(demoExpenses) });

      await db.appMeta.put({ id: CASH_DRAWER_META_KEY, value: JSON.stringify(recorded) });
      await db.appMeta.put({ id: CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY, value: JSON.stringify([receipt]) });
      await db.appMeta.put({ id: CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY, value: JSON.stringify(receipt) });
      await db.appMeta.put({ id: CASH_DRAWER_LAST_RECEIPT_META_KEY, value: JSON.stringify(receipt) });

      await db.appMeta.put({ id: DEMO_SEED_KEY, value: DEMO_SEED_VERSION });
    }
  );
}
