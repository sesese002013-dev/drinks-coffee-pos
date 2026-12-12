import { useEffect, useMemo, useState } from "react";
import { formatMoney } from "../../lib/money";
import { unitLabel } from "../../lib/units";
import type { Catalog } from "../catalog/types";
import AuditPage from "../audit/AuditPage";
import { loadInvoices } from "../invoices/invoiceRepo";
import { invoiceMoney, type Invoice } from "../invoices/types";
import type { StoreSettings } from "../settings/storeSettings";
import { expenseTotalsByCategory, loadExpenses, summarizeExpenses } from "../expenses/expensesRepo";
import { EXPENSE_SOURCE_LABELS, type Expense } from "../expenses/types";
import { loadCustomerAccounts } from "../customers/customersRepo";
import { loadSupplierAccounts } from "../suppliers/suppliersRepo";

type RangeKey = "today" | "week" | "month" | "custom" | "all";
type ReportType = "summary" | "profit" | "items" | "expenses";

const RANGES: { key: RangeKey; label: string; days: number | null }[] = [
  { key: "today", label: "اليوم", days: 1 },
  { key: "week", label: "٧ أيام", days: 7 },
  { key: "month", label: "٣٠ يومًا", days: 30 },
  { key: "custom", label: "مخصص", days: null },
  { key: "all", label: "الكل", days: null }
];

const REPORT_TYPES: { key: ReportType; label: string }[] = [
  { key: "summary", label: "الملخص" },
  { key: "profit", label: "الربحية" },
  { key: "items", label: "الأصناف" },
  { key: "expenses", label: "المصروفات" }
];

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDateInput(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const time = date.getTime();
  return Number.isNaN(time) ? null : startOfDay(time);
}

function formatFullDay(timestamp: number): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn", {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(timestamp));
}

function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function formatDay(timestamp: number): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "short", day: "numeric", month: "short" }).format(new Date(timestamp));
}

interface ItemReportRow {
  name: string;
  kind: "drink" | "coffee_weight";
  quantity: number;
  weightGrams: number;
  revenueMinor: number;
  costMinor: number;
  profitMinor: number;
}

export default function ReportsPage({
  catalog,
  settings,
  showAudit = false
}: {
  catalog: Catalog;
  settings: StoreSettings;
  showAudit?: boolean;
}) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customerDebtMinor, setCustomerDebtMinor] = useState(0);
  const [supplierPayableMinor, setSupplierPayableMinor] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"reports" | "audit">("reports");
  const [reportType, setReportType] = useState<ReportType>("summary");
  const [range, setRange] = useState<RangeKey>("week");
  const [customFrom, setCustomFrom] = useState(() => dateInputValue(Date.now() - 29 * 86400000));
  const [customTo, setCustomTo] = useState(() => dateInputValue(Date.now()));

  useEffect(() => {
    let active = true;
    Promise.all([loadInvoices(), loadExpenses(), loadCustomerAccounts(), loadSupplierAccounts()])
      .then(([invoiceRows, expenseRows, customerAccounts, supplierAccounts]) => {
        if (!active) return;
        setInvoices(invoiceRows);
        setExpenses(expenseRows);
        setCustomerDebtMinor(customerAccounts.reduce((sum, account) => sum + Math.max(0, account.balanceMinor), 0));
        setSupplierPayableMinor(supplierAccounts.reduce((sum, account) => sum + Math.max(0, account.balanceMinor), 0));
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل التقارير");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const report = useMemo(() => {
    const days = RANGES.find((item) => item.key === range)?.days ?? null;
    let since = days === null ? 0 : startOfDay(Date.now()) - (days - 1) * 86400000;
    let until = Number.POSITIVE_INFINITY;
    let invalidRange = false;

    if (range === "custom") {
      const fromTime = parseDateInput(customFrom);
      const toTime = parseDateInput(customTo);
      if (fromTime !== null && toTime !== null) {
        invalidRange = fromTime > toTime;
        since = Math.min(fromTime, toTime);
        until = Math.max(fromTime, toTime) + 86400000 - 1;
      }
    }

    const filtered = invoices.filter((invoice) => invoice.createdAt >= since && invoice.createdAt <= until);
    const filteredExpenses = expenses.filter((expense) => expense.spentAt >= since && expense.spentAt <= until);

    const costByItem = new Map(catalog.inventory.map((item) => [item.id, item.costPerUnitMinor ?? 0]));
    const lineCost = (line: Invoice["lines"][number]) =>
      (line.components ?? []).reduce((sum, component) => sum + component.quantity * (costByItem.get(component.inventoryItemId) ?? 0), 0);

    const totalMinor = filtered.reduce((sum, invoice) => sum + invoiceMoney(invoice).totalMinor, 0);
    const collectedMinor = filtered.reduce((sum, invoice) => sum + invoiceMoney(invoice).paidMinor, 0);
    const remainingMinor = Math.max(0, totalMinor - collectedMinor);
    const unitsSold = filtered.reduce(
      (sum, invoice) =>
        sum + invoice.lines.reduce((lineSum, line) => lineSum + (line.kind === "drink" ? line.quantity : 1), 0),
      0
    );

    const products = new Map<string, { name: string; units: number; revenueMinor: number }>();
    const employees = new Map<string, { name: string; count: number; totalMinor: number }>();
    const daysMap = new Map<string, { timestamp: number; count: number; totalMinor: number }>();
    const itemsMap = new Map<string, ItemReportRow>();
    let cogsMinor = 0;

    for (const invoice of filtered) {
      for (const line of invoice.lines) {
        const cost = lineCost(line);
        cogsMinor += cost;

        const current = products.get(line.name) ?? { name: line.name, units: 0, revenueMinor: 0 };
        current.units += line.kind === "drink" ? line.quantity : 1;
        current.revenueMinor += line.totalMinor;
        products.set(line.name, current);

        const item = itemsMap.get(line.name) ?? { name: line.name, kind: line.kind, quantity: 0, weightGrams: 0, revenueMinor: 0, costMinor: 0, profitMinor: 0 };
        if (line.kind === "drink") item.quantity += line.quantity;
        else item.weightGrams += line.weightGrams;
        item.revenueMinor += line.totalMinor;
        item.costMinor += cost;
        item.profitMinor += line.totalMinor - cost;
        itemsMap.set(line.name, item);
      }

      const employeeName = invoice.createdByName?.trim() || "غير معروف";
      const employee = employees.get(employeeName) ?? { name: employeeName, count: 0, totalMinor: 0 };
      employee.count += 1;
      employee.totalMinor += invoice.totalMinor;
      employees.set(employeeName, employee);

      const key = dayKey(invoice.createdAt);
      const day = daysMap.get(key) ?? { timestamp: invoice.createdAt, count: 0, totalMinor: 0 };
      day.count += 1;
      day.totalMinor += invoice.totalMinor;
      daysMap.set(key, day);
    }

    const expenseTotals = summarizeExpenses(filteredExpenses);
    const grossMinor = totalMinor - cogsMinor;
    const firstActivity = [...filtered.map((invoice) => invoice.createdAt), ...filteredExpenses.map((expense) => expense.spentAt)].reduce<number | null>(
      (lowest, timestamp) => (lowest === null || timestamp < lowest ? timestamp : lowest),
      null
    );
    const lastActivity = [...filtered.map((invoice) => invoice.createdAt), ...filteredExpenses.map((expense) => expense.spentAt)].reduce<number | null>(
      (highest, timestamp) => (highest === null || timestamp > highest ? timestamp : highest),
      null
    );

    return {
      invalidRange,
      periodStart: range === "all" ? firstActivity : since,
      periodEnd: until === Number.POSITIVE_INFINITY ? (lastActivity ?? Date.now()) : until,
      count: filtered.length,
      totalMinor,
      collectedMinor,
      remainingMinor,
      averageMinor: filtered.length > 0 ? Math.round(totalMinor / filtered.length) : 0,
      unitsSold,
      topProducts: Array.from(products.values()).sort((a, b) => b.revenueMinor - a.revenueMinor).slice(0, 8),
      employees: Array.from(employees.values()).sort((a, b) => b.totalMinor - a.totalMinor),
      days: Array.from(daysMap.values()).sort((a, b) => b.timestamp - a.timestamp).slice(0, 10),
      items: Array.from(itemsMap.values()).sort((a, b) => b.revenueMinor - a.revenueMinor),
      cogsMinor,
      grossMinor,
      expenses: filteredExpenses,
      expenseTotals,
      expenseByCategory: expenseTotalsByCategory(filteredExpenses),
      netProfitMinor: grossMinor - expenseTotals.totalMinor,
      drawerExpensesMinor: expenseTotals.drawerMinor,
      expectedDrawerMinor: collectedMinor - expenseTotals.drawerMinor
    };
  }, [invoices, expenses, range, customFrom, customTo, catalog.inventory]);

  const lowStock = catalog.inventory
    .filter((item) => item.stockQuantity <= item.lowStockLevel)
    .sort((a, b) => a.stockQuantity - b.stockQuantity)
    .slice(0, 6);

  const money = (minor: number) => formatMoney(minor, settings.currency);

  const periodLabel =
    range === "all"
      ? report.periodStart !== null
        ? `كل الحركات — من ${formatFullDay(report.periodStart)} إلى ${formatFullDay(report.periodEnd ?? Date.now())}`
        : "كل الحركات"
      : `من ${formatFullDay(report.periodStart ?? Date.now())} إلى ${formatFullDay(report.periodEnd ?? Date.now())}`;

  return (
    <section className="catalog-page" aria-labelledby="reports-title">
      <div className="page-heading">
        <span className="role-badge">للمدير</span>
        <h2 id="reports-title">التقارير</h2>
        <p>ملخص المبيعات والربحية والأصناف والمصروفات حسب الفترة، مع الفصل بين الربح والدرج والذمم، وأفضل الأصناف وأداء كل مستخدم وتنبيهات المخزون وسجل بكل حركة.</p>
      </div>

      {showAudit && (
        <div className="segmented-control report-views" role="tablist" aria-label="عرض التقارير أو سجل النشاط">
          <button
            type="button"
            role="tab"
            aria-selected={view === "reports"}
            className={view === "reports" ? "active" : ""}
            onClick={() => setView("reports")}
          >
            التقارير
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "audit"}
            className={view === "audit" ? "active" : ""}
            onClick={() => setView("audit")}
          >
            سجل النشاط
          </button>
        </div>
      )}

      {showAudit && view === "audit" ? (
        <AuditPage embedded />
      ) : (
        <>
          <div className="segmented-control report-range" role="tablist" aria-label="الفترة">
            {RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={range === item.key}
                className={range === item.key ? "active" : ""}
                onClick={() => setRange(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {range === "custom" && (
            <div className="report-custom" role="group" aria-label="اختيار فترة مخصصة">
              <label className="report-date">
                <span>من تاريخ</span>
                <input type="date" value={customFrom} max={customTo} onChange={(event) => setCustomFrom(event.target.value)} />
              </label>
              <label className="report-date">
                <span>إلى تاريخ</span>
                <input type="date" value={customTo} min={customFrom} onChange={(event) => setCustomTo(event.target.value)} />
              </label>
            </div>
          )}

          <div className="segmented-control report-views report-type-tabs" role="tablist" aria-label="نوع التقرير">
            {REPORT_TYPES.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={reportType === item.key}
                className={reportType === item.key ? "active" : ""}
                onClick={() => setReportType(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {report.invalidRange ? (
            <p className="form-error" role="alert">
              تاريخ البداية بعد تاريخ النهاية — صحّح الفترة لعرض النتائج.
            </p>
          ) : (
            <p className="report-period">{periodLabel}</p>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}

          {loading ? (
            <p className="catalog-empty">جارٍ تحميل التقارير...</p>
          ) : report.invalidRange ? null : (
            <>
              {reportType === "summary" && (
                <>
                  <div className="report-kpis">
                    <div className="report-kpi">
                      <span>إجمالي المبيعات</span>
                      <strong>{money(report.totalMinor)}</strong>
                    </div>
                    <div className="report-kpi report-kpi-collected">
                      <span>المحصّل فعليًا</span>
                      <strong>{money(report.collectedMinor)}</strong>
                    </div>
                    <div className={report.remainingMinor > 0 ? "report-kpi report-kpi-outstanding warn" : "report-kpi report-kpi-outstanding"}>
                      <span>الباقي على العملاء</span>
                      <strong>{money(report.remainingMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>عدد الفواتير</span>
                      <strong>{report.count}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>متوسط الفاتورة</span>
                      <strong>{money(report.averageMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>أصناف مباعة</span>
                      <strong>{report.unitsSold}</strong>
                    </div>
                  </div>

                  {report.count === 0 ? (
                    <div className="catalog-empty">
                      <strong>لا توجد فواتير في هذه الفترة</strong>
                      <span>غيّر الفترة أو احفظ فاتورة جديدة من شاشة البيع.</span>
                    </div>
                  ) : (
                    <div className="report-grid">
                      <section className="report-card" aria-labelledby="report-products-title">
                        <h3 id="report-products-title">أفضل الأصناف</h3>
                        <ul className="report-list">
                          {report.topProducts.map((product) => (
                            <li key={product.name}>
                              <span className="report-list-main">
                                <strong>{product.name}</strong>
                                <small>{product.units} مباع</small>
                              </span>
                              <span className="report-list-value">{money(product.revenueMinor)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>

                      <section className="report-card" aria-labelledby="report-days-title">
                        <h3 id="report-days-title">المبيعات حسب اليوم</h3>
                        <ul className="report-list">
                          {report.days.map((day) => (
                            <li key={day.timestamp}>
                              <span className="report-list-main">
                                <strong>{formatDay(day.timestamp)}</strong>
                                <small>{day.count} فاتورة</small>
                              </span>
                              <span className="report-list-value">{money(day.totalMinor)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>

                      <section className="report-card" aria-labelledby="report-employees-title">
                        <h3 id="report-employees-title">المبيعات حسب المستخدم</h3>
                        <ul className="report-list">
                          {report.employees.map((employee) => (
                            <li key={employee.name}>
                              <span className="report-list-main">
                                <strong>{employee.name}</strong>
                                <small>{employee.count} فاتورة</small>
                              </span>
                              <span className="report-list-value">{money(employee.totalMinor)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>

                      <section className="report-card" aria-labelledby="report-stock-title">
                        <h3 id="report-stock-title">تنبيهات المخزون</h3>
                        {lowStock.length === 0 ? (
                          <p className="report-empty">كل الخامات فوق الحد الأدنى.</p>
                        ) : (
                          <ul className="report-list">
                            {lowStock.map((item) => (
                              <li key={item.id}>
                                <span className="report-list-main">
                                  <strong>{item.name}</strong>
                                  <small className="warn">حد التنبيه {item.lowStockLevel}</small>
                                </span>
                                <span className="report-list-value warn">
                                  {item.stockQuantity} {unitLabel(item.baseUnit)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </div>
                  )}
                </>
              )}

              {reportType === "profit" && (
                <>
                  <div className="report-kpis">
                    <div className="report-kpi">
                      <span>إجمالي المبيعات</span>
                      <strong>{money(report.totalMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>تكلفة الخامات المباعة</span>
                      <strong>{money(report.cogsMinor)}</strong>
                    </div>
                    <div className="report-kpi report-kpi-collected">
                      <span>مجمل الربح</span>
                      <strong>{money(report.grossMinor)}</strong>
                    </div>
                    <div className="report-kpi report-kpi-outstanding warn">
                      <span>إجمالي المصروفات</span>
                      <strong>{money(report.expenseTotals.totalMinor)}</strong>
                    </div>
                    <div className={report.netProfitMinor < 0 ? "report-kpi warn" : "report-kpi"}>
                      <span>صافي الربح</span>
                      <strong>{money(report.netProfitMinor)}</strong>
                    </div>
                  </div>

                  <div className="report-grid">
                    <section className="report-card" aria-labelledby="report-profit-separation">
                      <h3 id="report-profit-separation">الربح / الدرج / الذمم</h3>
                      <ul className="report-list">
                        <li>
                          <span className="report-list-main"><strong>صافي الربح</strong><small>مبيعات − تكلفة − مصروفات</small></span>
                          <span className="report-list-value">{money(report.netProfitMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>النقد المحصّل من الفواتير</strong><small>المدفوع فعليًا في الفترة</small></span>
                          <span className="report-list-value">{money(report.collectedMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>مصروفات مدفوعة من الدرج</strong><small>خارجة من نقدية الدرج</small></span>
                          <span className="report-list-value warn">{money(report.drawerExpensesMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>صافي النقد المتوقع في الدرج</strong><small>محصّل − مصروفات الدرج</small></span>
                          <span className="report-list-value">{money(report.expectedDrawerMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>الآجل على العملاء في الفترة</strong><small>باقي فواتير الفترة</small></span>
                          <span className="report-list-value warn">{money(report.remainingMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>إجمالي ذمم العملاء</strong><small>كل الفترات — لنا</small></span>
                          <span className="report-list-value warn">{money(customerDebtMinor)}</span>
                        </li>
                        <li>
                          <span className="report-list-main"><strong>مستحقات الموردين</strong><small>كل الفترات — علينا</small></span>
                          <span className="report-list-value warn">{money(supplierPayableMinor)}</span>
                        </li>
                      </ul>
                    </section>

                    <section className="report-card" aria-labelledby="report-profit-notes">
                      <h3 id="report-profit-notes">كيف يُحسب الربح؟</h3>
                      <ul className="report-list report-notes">
                        <li>تكلفة الخامات = كمية كل مكوّن في الفاتورة × تكلفة الوحدة المُدخلة في المخزون.</li>
                        <li>الخامات التي لم تُحدّد لها تكلفة تُحسب بتكلفة صفر، فاضبط التكلفة من صفحة المخزون لدقة أعلى.</li>
                        <li>الربح محاسبي (استحقاق)، أما الدرج فيعرض النقد المحصّل فعليًا مطروحًا منه المصروفات من الدرج.</li>
                        <li>الذمم منفصلة تمامًا عن الربح: فاتورة آجلة تزيد الربح والذمة معًا دون أن تدخل الدرج.</li>
                      </ul>
                    </section>
                  </div>
                </>
              )}

              {reportType === "items" && (
                <section className="report-card" aria-labelledby="report-items-title">
                  <h3 id="report-items-title">تقرير الأصناف</h3>
                  {report.items.length === 0 ? (
                    <p className="report-empty">لا توجد أصناف مباعة في هذه الفترة.</p>
                  ) : (
                    <ul className="report-list report-items-list">
                      {report.items.map((item, index) => (
                        <li key={item.name}>
                          <span className="report-list-main">
                            <strong>
                              {item.name}
                              {index === 0 && <span className="report-top-badge">الأكثر مبيعًا</span>}
                            </strong>
                            <small>
                              {item.kind === "drink" ? `${item.quantity} مباع` : `${item.weightGrams} جرام`}
                              {" · "}تكلفة {money(item.costMinor)}
                            </small>
                          </span>
                          <span className="report-list-value">
                            {money(item.revenueMinor)}
                            <small className={item.profitMinor < 0 ? "warn" : undefined}>ربح {money(item.profitMinor)}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {reportType === "expenses" && (
                <>
                  <div className="report-kpis">
                    <div className="report-kpi">
                      <span>إجمالي المصروفات</span>
                      <strong>{money(report.expenseTotals.totalMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>من الدرج</span>
                      <strong>{money(report.expenseTotals.drawerMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>من الخزنة</span>
                      <strong>{money(report.expenseTotals.safeMinor)}</strong>
                    </div>
                    <div className="report-kpi">
                      <span>عدد الحركات</span>
                      <strong>{report.expenseTotals.count}</strong>
                    </div>
                  </div>

                  <div className="report-grid">
                    <section className="report-card" aria-labelledby="report-expenses-categories">
                      <h3 id="report-expenses-categories">الإجماليات حسب وجه الصرف</h3>
                      {report.expenseByCategory.length === 0 ? (
                        <p className="report-empty">لا توجد مصروفات في هذه الفترة.</p>
                      ) : (
                        <ul className="report-list">
                          {report.expenseByCategory.map((row) => (
                            <li key={row.id}>
                              <span className="report-list-main"><strong>{row.name}</strong><small>{row.count} حركة</small></span>
                              <span className="report-list-value">{money(row.totalMinor)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="report-card" aria-labelledby="report-expenses-details">
                      <h3 id="report-expenses-details">تفاصيل الحركات</h3>
                      {report.expenses.length === 0 ? (
                        <p className="report-empty">سجّل مصروفًا من صفحة المصروفات ليظهر هنا.</p>
                      ) : (
                        <ul className="report-list report-expenses-list">
                          {report.expenses.map((expense) => (
                            <li key={expense.id}>
                              <span className="report-list-main">
                                <strong>{expense.categoryName}</strong>
                                <small>
                                  {formatFullDay(expense.spentAt)} · {EXPENSE_SOURCE_LABELS[expense.source]}
                                  {expense.note ? ` · ${expense.note}` : ""}
                                </small>
                              </span>
                              <span className="report-list-value">{money(expense.amountMinor)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
