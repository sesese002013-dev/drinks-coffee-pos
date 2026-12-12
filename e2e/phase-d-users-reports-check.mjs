import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function fillLogin(username, pin) {
  await page.locator(".login-card").waitFor({ state: "visible" });
  await page.locator(".login-field input").nth(0).fill(username);
  await page.locator(".login-field input").nth(1).fill(pin);
  await page.getByRole("button", { name: "دخول", exact: true }).click();
}

async function loginAs(username, pin) {
  await fillLogin(username, pin);
  await page.locator(".app-body").waitFor({ state: "visible" });
}

async function logout() {
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await page.locator(".login-card").waitFor({ state: "visible" });
}

async function gotoRoute(label) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(350);
}

async function navLabels() {
  return page.evaluate(() => Array.from(document.querySelectorAll(".nav-button")).map((button) => button.textContent.trim()));
}

async function noOverflow(label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert(!overflow, "تمرير أفقي في " + label);
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.locator(".login-card").waitFor({ state: "visible" });

// 1) رفض رمز خاطئ.
await fillLogin("manager", "9999");
await page.locator(".form-error").first().waitFor();
assert((await page.locator(".form-error").first().innerText()).includes("الرمز غير صحيح"), "لم يُرفض الرمز الخاطئ");

// 2) دخول المدير وكل الأقسام.
await loginAs("manager", "1234");
const managerNav = await navLabels();
assert(managerNav.length === 11, "عدد أقسام المدير غير متوقع: " + managerNav.join(" | "));
assert(managerNav.some(label=>label.includes("الدرج")), "زر الدرج ناقص");
{ const s=managerNav.findIndex(label=>label.includes("البيع")); const d=managerNav.findIndex(label=>label.includes("الدرج")); const i=managerNav.findIndex(label=>label.includes("الفواتير")); assert(s>=0&&d===s+1&&i===d+1,"الترتيب يجب أن يكون البيع ثم الدرج ثم الفواتير"); }
assert(managerNav.includes("الموردون"), "قسم الموردون ناقص");
assert(managerNav.includes("المستخدمون") && managerNav.includes("التقارير"), "أقسام المدير ناقصة");
assert(!managerNav.includes("السجل"), "السجل ما زال قسمًا مستقلًا في التنقل");

// 3) إدارة المستخدمين: إضافة ثم رفض تكرار اسم الدخول.
await gotoRoute("المستخدمون");
assert(await page.locator(".catalog-row").count() === 2, "عدد المستخدمين الأولي غير متوقع");
await page.getByRole("button", { name: "مستخدم جديد", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("سالم الكاشير");
await page.locator(".catalog-form input").nth(1).fill("salem");
await page.locator(".catalog-form select").selectOption("cashier");
await page.locator(".catalog-form input[type=password]").fill("2222");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
assert(await page.locator(".catalog-row").count() === 3, "لم يُضف المستخدم الجديد");

await page.getByRole("button", { name: "مستخدم جديد", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("مكرر");
await page.locator(".catalog-form input").nth(1).fill("salem");
await page.locator(".catalog-form input[type=password]").fill("3333");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".catalog-form .form-error").waitFor();
assert((await page.locator(".catalog-form .form-error").innerText()).includes("مستخدم بالفعل"), "لم يُرفض اسم الدخول المكرر");
await page.getByRole("button", { name: "إلغاء", exact: true }).click();

// 4) حساب المدير الحالي محمي من التعطيل والحذف.
const selfRow = page.locator(".catalog-row").filter({ hasText: "manager" }).first();
assert(await selfRow.getByRole("button", { name: "تعطيل", exact: true }).isDisabled(), "زر تعطيل حسابك الحالي غير معطّل");
assert(await selfRow.getByRole("button", { name: "حذف", exact: true }).isDisabled(), "زر حذف حسابك الحالي غير معطّل");

// 4ب) صلاحيات الكاشير: مربع اختيار صغير ومنح صلاحية المنتجات.
let salemRow = page.locator(".catalog-row").filter({ hasText: "salem" }).first();
await salemRow.getByRole("button", { name: "تعديل", exact: true }).click();
const permissionBoxes = page.locator(".permission-option input[type=checkbox]");
assert(await permissionBoxes.count() === 5, "عدد صلاحيات الكاشير غير متوقع: " + await permissionBoxes.count());
const firstBox = await permissionBoxes.first().boundingBox();
assert(firstBox && firstBox.width <= 22 && firstBox.height <= 22, "مربع الصلاحية كبير جدًا: " + JSON.stringify(firstBox));
assert(await page.locator(".permission-option").filter({ hasText: "الفواتير" }).locator("input").isChecked(), "صلاحية الفواتير غير محددة افتراضيًا");
await page.locator(".permission-option").filter({ hasText: "المنتجات" }).locator("input").check();
await page.locator(".permission-option").filter({ hasText: "التقارير" }).locator("input").check();
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
salemRow = page.locator(".catalog-row").filter({ hasText: "salem" }).first();
assert((await salemRow.innerText()).includes("المنتجات"), "صلاحية المنتجات لا تظهر في بطاقة المستخدم");
assert((await salemRow.innerText()).includes("التقارير"), "صلاحية التقارير لا تظهر في بطاقة المستخدم");

await logout();
await loginAs("salem", "2222");
const salemNav = await navLabels();
assert(salemNav.includes("البيع") && salemNav.includes("الفواتير") && salemNav.includes("المنتجات") && salemNav.includes("التقارير"), "الصلاحيات الممنوحة لا تظهر في تنقل الكاشير: " + salemNav.join(" | "));
assert(!salemNav.includes("المستخدمون") && !salemNav.includes("المخزون"), "الكاشير يرى قسمًا بلا صلاحية: " + salemNav.join(" | "));

// الكاشير يستطيع إضافة منتج بعد منحه الصلاحية.
await gotoRoute("المنتجات");
await page.getByRole("button", { name: "منتج جديد", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("منتج الكاشير");
await page.locator(".catalog-form input").nth(1).fill("إضافة");
await page.locator(".catalog-form input").nth(2).fill("4.00");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
assert(await page.locator(".catalog-row").filter({ hasText: "منتج الكاشير" }).count() === 1, "لم يستطع الكاشير إضافة منتج بصلاحية المنتجات");

// التقارير متاحة للكاشير المصرّح له، لكن السجل يبقى للمدير فقط.
await gotoRoute("التقارير");
await page.locator(".report-kpis").waitFor();
assert(await page.getByRole("tab", { name: "سجل النشاط", exact: true }).count() === 0, "الكاشير يرى زر سجل النشاط");
assert(await page.locator(".audit-panel").count() === 0, "سجل النشاط ظاهر للكاشير");

await logout();
await loginAs("manager", "1234");
await gotoRoute("المستخدمون");

// 5) حذف المستخدم الجديد بخطوتين.
salemRow = page.locator(".catalog-row").filter({ hasText: "salem" }).first();
await salemRow.getByRole("button", { name: "حذف", exact: true }).click();
const adminDeleteDialog=page.locator(".admin-delete-dialog");await adminDeleteDialog.waitFor();
await adminDeleteDialog.getByRole("button", { name: "تأكيد الحذف", exact: true }).click();
await page.waitForTimeout(250);
assert(await page.locator(".catalog-row").count() === 2, "لم يُحذف المستخدم الجديد");

// 6) دخول الكاشير يرى البيع والفواتير فقط.
await logout();
await loginAs("cashier", "1111");
const cashierNav = await navLabels();
assert(cashierNav.length === 5, "عدد أقسام الكاشير غير متوقع: " + cashierNav.join(" | "));
assert(cashierNav.some(label=>label.includes("الدرج")), "الكاشير لا يرى الدرج");
for (const required of ["البيع","العملاء","الموردون","الفواتير"]) assert(cashierNav.includes(required), "قسم الكاشير ناقص: "+required);
await gotoRoute("الفواتير");
assert(!(await page.locator(".inventory-summary").innerText()).includes("إجمالي المبيعات"), "الكاشير يرى إجمالي المبيعات");

// 7) الكاشير يحفظ فاتورة.
await gotoRoute("البيع");
await page.locator(".product-button").filter({ hasText: "قهوة سادة" }).first().click();
await page.locator(".checkout-button").click();
await page.locator(".receipt-modal").waitFor();
const receiptTotal = await page.locator(".receipt-total strong").innerText();
assert(receiptTotal.includes("5.00"), "إجمالي فاتورة الكاشير غير صحيح: " + receiptTotal);
await page.locator(".receipt-actions .secondary-button").click();

await gotoRoute("الفواتير");
const invoiceRow = await page.locator(".catalog-row").first().innerText();
assert(invoiceRow.includes("الكاشير"), "اسم الكاشير لا يظهر في الفاتورة: " + invoiceRow);

// 8) تقارير المدير تجمع فاتورة الكاشير.
await logout();
await loginAs("manager", "1234");
await gotoRoute("التقارير");
const reportsText = await page.locator(".report-kpis").innerText();
assert(reportsText.includes("5.00"), "إجمالي التقرير لا يحتسب فاتورة الكاشير: " + reportsText);
assert((await page.locator(".report-card").filter({ hasText: "المبيعات حسب المستخدم" }).innerText()).includes("الكاشير"), "تقرير المستخدمين لا يعرض الكاشير");
assert((await page.locator(".report-card").filter({ hasText: "أفضل الأصناف" }).innerText()).includes("قهوة سادة"), "أفضل الأصناف لا يعرض المشروب");

// 8ب) فلتر زمني مخصص: استبعاد فواتير خارج الفترة ثم إرجاع اليوم.
await page.getByRole("tab", { name: "مخصص", exact: true }).click();
const fromDate = page.locator(".report-date input").nth(0);
const toDate = page.locator(".report-date input").nth(1);
await fromDate.fill("2000-01-01");
await toDate.fill("2000-01-31");
await page.waitForTimeout(250);
assert((await page.locator(".report-kpis").innerText()).includes("0.00"), "الفلتر المخصص لا يستبعد الفواتير خارج الفترة");
assert(await page.locator(".catalog-empty").filter({ hasText: "لا توجد فواتير في هذه الفترة" }).count() === 1, "لا تظهر حالة فراغ للفترة القديمة");

// فترة معكوسة: تاريخ البداية بعد النهاية.
await fromDate.fill("2026-12-31");
await toDate.fill("2026-02-01");
await page.waitForTimeout(250);
const invalidMessage = await page.locator("section[aria-labelledby=reports-title] .form-error").innerText();
assert(invalidMessage.includes("تاريخ البداية بعد تاريخ النهاية"), "الفترة المعكوسة لم تُرفض: " + invalidMessage);
assert(await page.locator(".report-kpis").count() === 0, "عُرضت نتائج لفترة غير صحيحة");

const todayValue = await page.evaluate(() => {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
});
await fromDate.fill(todayValue);
await toDate.fill(todayValue);
await page.waitForTimeout(300);
assert((await page.locator(".report-kpis").innerText()).includes("5.00"), "الفلتر المخصص لا يحتسب فاتورة اليوم");
assert((await page.locator(".report-period").innerText()).includes("من"), "لا يظهر نطاق الفترة المختارة");

// 8ج) سجل النشاط داخل التقارير: يسجل من أضاف ومن باع، وتنسيقه سليم.
await page.getByRole("tab", { name: "سجل النشاط", exact: true }).click();
await page.locator(".audit-list").waitFor();
const auditText = await page.locator(".audit-list").innerText();
assert(auditText.includes("أضاف مستخدم") || auditText.includes("حذف مستخدم"), "السجل لا يسجل عمليات المستخدمين");
assert(auditText.includes("حفظ فاتورة") && auditText.includes("الكاشير"), "السجل لا يسجل الفاتورة باسم من أنشأها");
assert(await page.locator(".audit-panel").count() === 1, "السجل لا يظهر داخل صفحة التقارير");
assert(await page.locator(".audit-row").first().locator(".audit-summary").count() === 1, "تنسيق صف السجل غير سليم");
const rowBox = await page.locator(".audit-row").first().boundingBox();
assert(rowBox && rowBox.height >= 50, "صف السجل مضغوط: " + JSON.stringify(rowBox));
await page.getByRole("tab", { name: "التقارير", exact: true }).click();

// 9) عرض 320px لكل الصفحات الجديدة.
await page.setViewportSize({ width: 320, height: 640 });
for (const label of ["المستخدمون", "التقارير"]) {
  await gotoRoute(label);
  await noOverflow(label + " 320px");
  const navHeight = await page.evaluate(() => +document.querySelector(".main-nav").getBoundingClientRect().height.toFixed(1));
  assert(navHeight <= 70, "شريط التنقل تمدد في " + label);
}
await gotoRoute("التقارير");
await page.getByRole("tab", { name: "سجل النشاط", exact: true }).click();
await noOverflow("السجل داخل التقارير 320px");
await page.getByRole("tab", { name: "التقارير", exact: true }).click();

// 10) الجلسة تصمد بعد إعادة التحميل.
await page.reload({ waitUntil: "networkidle" });
await page.locator(".app-body").waitFor({ state: "visible" });
assert((await navLabels()).includes("التقارير"), "فُقدت جلسة المدير بعد إعادة التحميل");

await browser.close();
assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "أخطاء Console: " + JSON.stringify(consoleErrors));

console.log(JSON.stringify({
  login: "رمز خاطئ مرفوض، مدير وكاشير يعملان",
  managerNav,
  cashierNav,
  users: "إضافة، رفض التكرار، حماية الحساب الحالي، حذف بخطوتين",
  cashierInvoice: receiptTotal,
  managerReport: "يحتسب فاتورة الكاشير",
  sessionRestore: true,
  smallViewport: "320px بدون تداخل",
  errors,
  consoleErrors
}, null, 2));
