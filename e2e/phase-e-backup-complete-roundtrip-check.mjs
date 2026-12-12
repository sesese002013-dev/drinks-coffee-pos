import { chromium } from "playwright";
import { writeFile, unlink } from "node:fs/promises";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const backupPath = "e2e/tmp-full-backup-roundtrip.json";
const reserved = ["cloud-backup-state","cloud-backup-config","cloud-backup-key-check","cloud-backup-device-id","local-backup-last-export-at","sync-state","sync-settings"];
const operationalTables = ["storeSettings","inventoryItems","drinkProducts","coffeeWeightProducts","invoices","users","auditLog"];
function assert(condition, message) { if (!condition) throw new Error(message); }

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await loginAsManager(page);

const exported = await page.evaluate(async () => {
  const { db } = await import("/src/db/db.ts");
  const customers = await import("/src/features/customers/customersRepo.ts");
  const suppliers = await import("/src/features/suppliers/suppliersRepo.ts");
  const drawer = await import("/src/features/cashDrawer/cashDrawerRepo.ts");
  const { saveInvoice } = await import("/src/features/invoices/invoiceRepo.ts");
  const { createSnapshot } = await import("/src/features/backup/snapshot.ts");
  const { coffeePriceMinor } = await import("/src/lib/money.ts");

  const customer = await customers.saveCustomer({ id: "full-rt-customer", name: "عميل النسخة الكاملة", phone: "0100", address: "عنوان", note: "ملاحظة" });
  await customers.recordCustomerTransaction({ customerId: customer.id, kind: "charge", amountMinor: 9000, note: "ذمة يدوية" });
  await customers.recordCustomerTransaction({ customerId: customer.id, kind: "payment", amountMinor: 3000, note: "تحصيل يدوي" });
  const supplier = await suppliers.saveSupplier({ id: "full-rt-supplier", name: "مورد النسخة الكاملة" });
  await suppliers.recordSupplierTransaction({ supplierId: supplier.id, kind: "charge", amountMinor: 7000, note: "مستحق" });
  await suppliers.recordSupplierTransaction({ supplierId: supplier.id, kind: "payment", amountMinor: 2500, note: "دفعة" });

  const coffee = (await db.coffeeWeightProducts.toArray())[0];
  const totalMinor = coffeePriceMinor(coffee.pricePerKiloMinor, 300);
  await saveInvoice({
    id: "full-rt-invoice", customerId: customer.id, customerName: customer.name, currency: "EGP",
    paidMinor: totalMinor - 250, paymentChannel: "cash", createdBy: { id: "manager", name: "مدير" },
    lines: [{ kind: "coffee_weight", lineId: "full-rt-line", productId: coffee.id, name: coffee.name, inventoryItemId: coffee.inventoryItemId, weightGrams: 300, pricePerKiloMinor: coffee.pricePerKiloMinor, totalMinor }]
  });
  await drawer.confirmCashDrawerReceiptSimple({ cashActualMinor: 4321, transfersActualMinor: 8765, note: "درج النسخة الكاملة" });
  const snapshot = await createSnapshot();
  const json = JSON.stringify(snapshot, null, 2);

  // أفسد البيانات بعد التصدير للتأكد أن الاستعادة هي التي أعادتها.
  await db.invoices.clear();
  await db.appMeta.put({ id: "customers-ledger-customers", value: "[]" });
  await db.appMeta.put({ id: "customers-ledger-transactions", value: "[]" });
  await db.appMeta.put({ id: "suppliers-ledger-suppliers", value: "[]" });
  await db.appMeta.put({ id: "suppliers-ledger-transactions", value: "[]" });
  return { json, counts: snapshot.counts };
});
await writeFile(backupPath, exported.json, "utf8");
const snapshot = JSON.parse(exported.json);
const metaValue = (key) => snapshot.data.appMeta.find((row) => row.id === key)?.value ?? "";
assert(JSON.parse(metaValue("customers-ledger-customers")).length === 1, "customer missing from export");
assert(JSON.parse(metaValue("customers-ledger-transactions")).length === 4, "customer transactions missing from export");
assert(JSON.parse(metaValue("suppliers-ledger-suppliers")).length === 1, "supplier missing from export");
assert(JSON.parse(metaValue("suppliers-ledger-transactions")).length === 2, "supplier transactions missing from export");
assert(JSON.parse(metaValue("cash-drawer-simple-receipts")).length === 1, "drawer missing from export");
assert(snapshot.data.invoices.length === 1, "invoice missing from export");
const exportedInvoice = snapshot.data.invoices[0];
assert(exportedInvoice.paidMinor > 0 && exportedInvoice.remainingMinor === 250, "invoice paid/remaining not exported");

await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
await page.locator(".local-file-backup-card").waitFor();
await page.getByRole("button", { name: "استعادة نسخة", exact: true }).click();
const dialog = page.locator(".restore-dialog");
await dialog.waitFor();
assert((await dialog.locator('input[type="password"]').count()) === 0, "password requested before file selection");
await dialog.locator('input[type="file"]').setInputFiles(backupPath);
assert((await dialog.locator('input[type="password"]').count()) === 0, "password requested for plain JSON");
await dialog.getByRole("button", { name: "فحص الملف" }).click();
await dialog.locator(".restore-preview").waitFor();
assert((await dialog.locator('input[type="password"]').count()) === 0, "password requested after checking plain JSON");
const preview = await dialog.locator(".restore-preview").innerText();
assert(preview.includes("غير مشفرة"), "plain snapshot type not shown");
assert(preview.includes("العملاء"), "customers not shown in preview");
assert(preview.includes("سجلات الدرج"), "drawer not shown in preview");
await dialog.getByRole("button", { name: "استعادة واستبدال البيانات" }).click();
await page.locator(".login-card").waitFor({ timeout: 20000 });
await loginAsManager(page);

await page.getByRole("button", { name: "العملاء", exact: true }).click();
const customerCard = page.locator(".customer-card").filter({ hasText: "عميل النسخة الكاملة" });
await customerCard.waitFor();
const customerText = await customerCard.innerText();
assert(customerText.includes("117.00"), "customer charges not restored");
assert(customerText.includes("54.50"), "customer payments not restored");
assert(customerText.includes("62.50"), "customer balance not restored");

await page.getByRole("button", { name: "الفواتير", exact: true }).click();
await page.locator(".catalog-row").first().waitFor();
const invoiceText = await page.locator(".catalog-row").first().innerText();
assert(invoiceText.includes("عميل النسخة الكاملة"), "invoice/customer link not restored");
assert(invoiceText.includes("الإجمالي") && invoiceText.includes("المدفوع") && invoiceText.includes("الباقي"), "invoice list missing total/paid/remaining labels");
assert(invoiceText.includes("27.00") && invoiceText.includes("24.50") && invoiceText.includes("2.50"), "invoice list total/paid/remaining amounts wrong: " + invoiceText);
await page.getByRole("button", { name: "الدرج", exact: true }).click();
await page.locator(".cash-drawer-dialog").waitFor();
await page.locator(".cash-drawer-simple-grid").waitFor();
const drawerText = await page.locator(".cash-drawer-dialog").innerText();
assert(drawerText.includes("النقدي في الدرج") && drawerText.includes("التحويلات"), "drawer not restored");

const comparison = await page.evaluate(async ({ tables, reserved }) => {
  const { db } = await import("/src/db/db.ts");
  const after = {};
  for (const table of tables) {
    const rows = await db.table(table).toArray();
    rows.sort((a, b) => String(a.id ?? "").localeCompare(String(b.id ?? "")));
    after[table] = rows;
  }
  const metaRows = await db.appMeta.toArray();
  after.appMeta = Object.fromEntries(metaRows.filter((row) => !reserved.includes(row.id)).map((row) => [row.id, row.value]));
  const version = db.verno;
  return { after, version };
}, { tables: operationalTables, reserved });
for (const table of operationalTables) {
  const expected = JSON.stringify(snapshot.data[table]);
  const actual = JSON.stringify(comparison.after[table]);
  assert(expected === actual, table + " differs after restore");
}
const expectedMeta = Object.fromEntries(snapshot.data.appMeta.map((row) => [row.id, row.value]));
assert(JSON.stringify(expectedMeta) === JSON.stringify(comparison.after.appMeta), "appMeta (customers/suppliers/drawer/settings) differs after restore");
assert(comparison.version === 5, "Dexie schema version changed");

await browser.close();
await unlink(backupPath).catch(() => undefined);
assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "console errors: " + JSON.stringify(consoleErrors));
console.log(JSON.stringify({
  plainRestoreWithoutKey: true,
  exportIncludesCustomers: true,
  exportIncludesCustomerTransactions: true,
  exportIncludesSuppliers: true,
  exportIncludesDrawer: true,
  exportIncludesInvoices: true,
  invoicePaidAndRemainingPreserved: true,
  allOperationalTablesExact: true,
  customerSupplierDrawerSettingsExact: true,
  uiCustomersRestored: true,
  uiInvoicesRestored: true,
  uiDrawerRestored: true,
  schemaVersion: comparison.version
}, null, 2));
