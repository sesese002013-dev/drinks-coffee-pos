import { useEffect, useMemo, useState } from "react";
import { formatMoney } from "../../lib/money";
import { unitLabel } from "../../lib/units";
import type { Catalog } from "../catalog/types";
import AuditPage from "../audit/AuditPage";
import { loadInvoices } from "../invoices/invoiceRepo";
import { invoiceMoney, type Invoice } from "../invoices/types";
import type { StoreSettings } from "../settings/storeSettings";

type RangeKey = "today" | "week" | "month" | "custom" | "all";

const RANGES: { key: RangeKey; label: string; days: number | null }[] = [
  { key: "today", label: "اليوم", days: 1 },
  { key: "week", label: "٧ أيام", days: 7 },
  { key: "month", label: "٣٠ يومًا", days: 30 },
  { key: "custom", label: "مخصص", days: null },
  { key: "all", label: "الكل", days: null }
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"reports" | "audit">("reports");
  const [range, setRange] = useState<RangeKey>("week");
  const [customFrom, setCustomFrom] = useState(() => dateInputValue(Date.now() - 29 * 86400000));
  const [customTo, setCustomTo] = useState(() => dateInputValue(Date.now()));

  useEffect(() => {
    let active = true;
    loadInvoices()
      .then((rows) => {
        if (active) setInvoices(rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل الفواتير");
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

    const filtered = invoices.filter(
      (invoice) => invoice.createdAt >= since && invoice.createdAt <= until
    );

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

    for (const invoice of filtered) {
      for (const line of invoice.lines) {
        const current = products.get(line.name) ?? { name: line.name, units: 0, revenueMinor: 0 };
        current.units += line.kind === "drink" ? line.quantity : 1;
        current.revenueMinor += line.totalMinor;
        products.set(line.name, current);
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

    const firstInvoice = filtered.reduce<number | null>(
      (lowest, invoice) => (lowest === null || invoice.createdAt < lowest ? invoice.createdAt : lowest),
      null
    );
    const lastInvoice = filtered.reduce<number | null>(
      (highest, invoice) => (highest === null || invoice.createdAt > highest ? invoice.createdAt : highest),
      null
    );

    return {
      invalidRange,
      periodStart: range === "all" ? firstInvoice : since,
      periodEnd: until === Number.POSITIVE_INFINITY ? (lastInvoice ?? Date.now()) : until,
      count: filtered.length,
      totalMinor,
      collectedMinor,
      remainingMinor,
      averageMinor: filtered.length > 0 ? Math.round(totalMinor / filtered.length) : 0,
      unitsSold,
      topProducts: Array.from(products.values()).sort((a, b) => b.revenueMinor - a.revenueMinor).slice(0, 8),
      employees: Array.from(employees.values()).sort((a, b) => b.totalMinor - a.totalMinor),
      days: Array.from(daysMap.values()).sort((a, b) => b.timestamp - a.timestamp).slice(0, 10)
    };
  }, [invoices, range, customFrom, customTo]);

  const lowStock = catalog.inventory
    .filter((item) => item.stockQuantity <= item.lowStockLevel)
    .sort((a, b) => a.stockQuantity - b.stockQuantity)
    .slice(0, 6);

  const money = (minor: number) => formatMoney(minor, settings.currency);

  const periodLabel =
    range === "all"
      ? report.periodStart !== null
        ? `كل الفواتير — من ${formatFullDay(report.periodStart)} إلى ${formatFullDay(report.periodEnd ?? Date.now())}`
        : "كل الفواتير"
      : `من ${formatFullDay(report.periodStart ?? Date.now())} إلى ${formatFullDay(report.periodEnd ?? Date.now())}`;

  return (
    <section className="catalog-page" aria-labelledby="reports-title">
      <div className="page-heading">
        <span className="role-badge">للمدير</span>
        <h2 id="reports-title">التقارير</h2>
        <p>ملخص المبيعات من الفواتير المحفوظة، مع أفضل الأصناف وأداء كل مستخدم وتنبيهات المخزون، وسجل بكل حركة.</p>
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
            <input
              type="date"
              value={customFrom}
              max={customTo}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
          </label>
          <label className="report-date">
            <span>إلى تاريخ</span>
            <input
              type="date"
              value={customTo}
              min={customFrom}
              onChange={(event) => setCustomTo(event.target.value)}
            />
          </label>
        </div>
      )}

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
        </>
      )}
    </section>
  );
}
