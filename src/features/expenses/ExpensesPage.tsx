import { useEffect, useMemo, useState, type FormEvent } from "react";
import AdminDeleteDialog from "../../components/AdminDeleteDialog";
import { formatMoney } from "../../lib/money";
import {
  deleteExpense,
  expenseTotalsByCategory,
  loadExpenseCategories,
  loadExpenses,
  saveExpense,
  saveExpenseCategory,
  setExpenseCategoryActive,
  summarizeExpenses
} from "./expensesRepo";
import { EXPENSE_SOURCE_LABELS, type Expense, type ExpenseCategory, type ExpenseSource } from "./types";

function dateInputValue(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDateInput(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}

function parseMoneyInput(value: string): number | null {
  const clean = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return null;
  const [major, minor = ""] = clean.split(".");
  const result = Number(major) * 100 + Number(minor.padEnd(2, "0"));
  return Number.isSafeInteger(result) && result > 0 ? result : null;
}

function formatDay(timestamp: number): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn", { day: "numeric", month: "short", year: "numeric" }).format(new Date(timestamp));
}

export default function ExpensesPage({ currency = "EGP" }: { currency?: string }) {
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState<"records" | "categories">("records");

  const [dateText, setDateText] = useState(() => dateInputValue());
  const [categoryId, setCategoryId] = useState("");
  const [amountText, setAmountText] = useState("");
  const [source, setSource] = useState<ExpenseSource>("drawer");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [categoryName, setCategoryName] = useState("");
  const [editingCategoryId, setEditingCategoryId] = useState("");
  const [deleteId, setDeleteId] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([loadExpenseCategories(), loadExpenses()])
      .then(([nextCategories, nextExpenses]) => {
        if (!active) return;
        setCategories(nextCategories);
        setExpenses(nextExpenses);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل المصروفات");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const close = () => setDeleteId("");
    window.addEventListener("cafe-close-modals", close);
    return () => window.removeEventListener("cafe-close-modals", close);
  }, []);

  const activeCategories = useMemo(() => categories.filter((category) => category.active), [categories]);
  const totals = useMemo(() => summarizeExpenses(expenses), [expenses]);
  const byCategory = useMemo(() => expenseTotalsByCategory(expenses), [expenses]);
  const money = (minor: number) => formatMoney(minor, currency);

  async function refresh(): Promise<void> {
    const [nextCategories, nextExpenses] = await Promise.all([loadExpenseCategories(), loadExpenses()]);
    setCategories(nextCategories);
    setExpenses(nextExpenses);
  }

  function resetExpenseForm(): void {
    setDateText(dateInputValue());
    setCategoryId("");
    setAmountText("");
    setSource("drawer");
    setNote("");
  }

  async function handleExpenseSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError("");
    setStatus("");
    const spentAt = parseDateInput(dateText);
    if (spentAt === null) { setError("تاريخ المصروف غير صالح"); return; }
    const amountMinor = parseMoneyInput(amountText);
    if (amountMinor === null) { setError("أدخل مبلغًا صحيحًا أكبر من صفر (مثال 125.50)"); return; }
    if (!categoryId) { setError("اختر وجه الصرف"); return; }
    setSaving(true);
    try {
      await saveExpense({ categoryId, amountMinor, spentAt, source, note });
      await refresh();
      setStatus("تم تسجيل المصروف.");
      resetExpenseForm();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ المصروف");
    } finally {
      setSaving(false);
    }
  }

  async function handleCategorySubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError("");
    setStatus("");
    setSaving(true);
    try {
      await saveExpenseCategory({ id: editingCategoryId || undefined, name: categoryName });
      await refresh();
      setStatus(editingCategoryId ? "تم تحديث وجه الصرف." : "تمت إضافة وجه الصرف.");
      setCategoryName("");
      setEditingCategoryId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ وجه الصرف");
    } finally {
      setSaving(false);
    }
  }

  async function toggleCategory(category: ExpenseCategory): Promise<void> {
    setError("");
    setStatus("");
    try {
      await setExpenseCategoryActive(category.id, !category.active);
      await refresh();
      setStatus(category.active ? "تم تعطيل وجه الصرف." : "تم تفعيل وجه الصرف.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر تحديث وجه الصرف");
    }
  }

  async function handleDelete(id: string, adminPin?: string): Promise<void> {
    setError("");
    setStatus("");
    try {
      await deleteExpense(id, adminPin);
      await refresh();
      setDeleteId("");
      setStatus("تم حذف المصروف.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حذف المصروف");
    }
  }

  return (
    <section className="catalog-page expenses-page" aria-labelledby="expenses-title">
      <div className="catalog-heading">
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="expenses-title">المصروفات</h2>
          <p>تسجيل المصروفات وأوجه الصرف، مع تمييز ما يُدفع من الدرج عمّا يُدفع من الخزنة.</p>
        </div>
      </div>

      <div className="segmented-control report-views" role="tablist" aria-label="عرض المصروفات أو أوجه الصرف">
        <button type="button" role="tab" aria-selected={tab === "records"} className={tab === "records" ? "active" : ""} onClick={() => setTab("records")}>المصروفات</button>
        <button type="button" role="tab" aria-selected={tab === "categories"} className={tab === "categories" ? "active" : ""} onClick={() => setTab("categories")}>أوجه الصرف</button>
      </div>

      <div className="report-kpis">
        <div className="report-kpi"><span>إجمالي المصروفات</span><strong>{money(totals.totalMinor)}</strong></div>
        <div className="report-kpi"><span>مدفوعة من الدرج</span><strong>{money(totals.drawerMinor)}</strong></div>
        <div className="report-kpi"><span>مدفوعة من الخزنة</span><strong>{money(totals.safeMinor)}</strong></div>
        <div className="report-kpi"><span>عدد الحركات</span><strong>{totals.count}</strong></div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {status && <p className="form-success" role="status">{status}</p>}

      {tab === "records" ? (
        <>
          <form className="settings-group catalog-form" onSubmit={handleExpenseSubmit} aria-label="تسجيل مصروف">
            <div className="group-heading">
              <h3>تسجيل مصروف</h3>
              <p>المصروف من الدرج يُربط بحركة الدرج ويظهر في بطاقة الدرج.</p>
            </div>
            <div className="field-grid">
              <label>
                التاريخ
                <input type="date" value={dateText} max={dateInputValue()} onChange={(event) => setDateText(event.target.value)} required />
              </label>
              <label>
                وجه الصرف
                <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
                  <option value="">اختر وجه الصرف</option>
                  {activeCategories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </label>
              <label>
                المبلغ
                <input inputMode="decimal" value={amountText} onChange={(event) => setAmountText(event.target.value)} placeholder="0.00" required />
              </label>
              <label>
                مصدر الصرف
                <select value={source} onChange={(event) => setSource(event.target.value as ExpenseSource)}>
                  <option value="drawer">الدرج (نقدية الكاشير)</option>
                  <option value="safe">الخزنة</option>
                </select>
              </label>
            </div>
            <label>
              ملاحظات
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} rows={2} placeholder="اختياري" />
            </label>
            {source === "drawer" && <p className="field-help">سيُسجّل هذا المصروف كحركة من الدرج: يظهر في بطاقة الدرج ضمن مصروفات اليوم ولا يُغيّر رصيد الفواتير المحصّلة.</p>}
            <div className="catalog-form-actions">
              <button type="submit" className="primary-button" disabled={saving}>{saving ? "جارٍ الحفظ..." : "حفظ المصروف"}</button>
              <button type="button" className="secondary-button" onClick={resetExpenseForm}>إلغاء</button>
            </div>
          </form>

          {loading ? (
            <p className="catalog-empty">جارٍ تحميل المصروفات...</p>
          ) : expenses.length === 0 ? (
            <div className="catalog-empty"><strong>لا توجد مصروفات مسجلة</strong><span>أضف أول مصروف من النموذج بالأعلى.</span></div>
          ) : (
            <ul className="catalog-list">
              {expenses.map((expense) => (
                <li className="catalog-row expense-row" key={expense.id}>
                  <div className="catalog-row-main">
                    <strong>{expense.categoryName} — {money(expense.amountMinor)}</strong>
                    <span className="catalog-meta">
                      <span className={`expense-source expense-source-${expense.source}`}>{EXPENSE_SOURCE_LABELS[expense.source]}</span>
                      <span className="catalog-sub">{formatDay(expense.spentAt)}</span>
                    </span>
                    {expense.note && <span className="catalog-sub">{expense.note}</span>}
                    {expense.createdByName && <span className="catalog-sub">سجّله: {expense.createdByName}</span>}
                  </div>
                  <div className="catalog-row-actions">
                    <button type="button" className="text-button danger" onClick={() => setDeleteId(expense.id)}>حذف</button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {byCategory.length > 0 && (
            <section className="report-card" aria-labelledby="expense-categories-totals">
              <h3 id="expense-categories-totals">إجمالي المصروفات حسب الوجه</h3>
              <ul className="report-list">
                {byCategory.map((row) => (
                  <li key={row.id}>
                    <span className="report-list-main"><strong>{row.name}</strong><small>{row.count} حركة</small></span>
                    <span className="report-list-value">{money(row.totalMinor)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <>
          <form className="settings-group catalog-form" onSubmit={handleCategorySubmit} aria-label="إضافة وجه صرف">
            <div className="group-heading">
              <h3>{editingCategoryId ? "تعديل وجه الصرف" : "وجه صرف جديد"}</h3>
              <p>الأوجه المعطّلة تبقى في السجل والتقارير ولا تظهر عند تسجيل مصروف جديد.</p>
            </div>
            <div className="field-grid">
              <label>
                الاسم
                <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} maxLength={60} required placeholder="مثال: إيجار" />
              </label>
            </div>
            <div className="catalog-form-actions">
              <button type="submit" className="primary-button" disabled={saving}>{saving ? "جارٍ الحفظ..." : editingCategoryId ? "حفظ التعديل" : "إضافة الوجه"}</button>
              {editingCategoryId && <button type="button" className="secondary-button" onClick={() => { setEditingCategoryId(""); setCategoryName(""); }}>إلغاء</button>}
            </div>
          </form>

          {loading ? (
            <p className="catalog-empty">جارٍ تحميل أوجه الصرف...</p>
          ) : (
            <ul className="catalog-list">
              {categories.map((category) => (
                <li className="catalog-row" key={category.id}>
                  <div className="catalog-row-main">
                    <strong>{category.name}</strong>
                    <span className="catalog-meta">
                      <span className={category.active ? "stock-badge" : "stock-badge low"}>{category.active ? "مفعّل" : "معطّل"}</span>
                    </span>
                  </div>
                  <div className="catalog-row-actions">
                    <button type="button" className="secondary-button" onClick={() => { setEditingCategoryId(category.id); setCategoryName(category.name); }}>تعديل</button>
                    <button type="button" className="text-button" onClick={() => void toggleCategory(category)}>{category.active ? "تعطيل" : "تفعيل"}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {deleteId && (
        <AdminDeleteDialog
          title="حذف مصروف"
          description={expenses.find((expense) => expense.id === deleteId)?.categoryName}
          onCancel={() => setDeleteId("")}
          onConfirm={(adminPin) => void handleDelete(deleteId, adminPin)}
        />
      )}
    </section>
  );
}
