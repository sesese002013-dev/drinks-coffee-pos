import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { requireDeletePermission } from "../users/deleteAuthorization";
import { restoreSession } from "../users/userRepo";
import type { Expense, ExpenseCategory, ExpenseInput, ExpenseSource } from "./types";

export const EXPENSE_CATEGORIES_META_KEY = "expense-categories";
export const EXPENSES_META_KEY = "expenses";

export const DEFAULT_EXPENSE_CATEGORY_NAMES = [
  "إيجار",
  "كهرباء",
  "خامات",
  "صيانة",
  "رواتب",
  "نظافة",
  "متفرقات"
];

function parseRows<T>(value: string | undefined): T[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

async function readMeta<T>(key: string): Promise<T[]> {
  const row = await db.appMeta.get(key);
  return parseRows<T>(row?.value);
}

async function writeMeta<T>(key: string, value: T[]): Promise<void> {
  await db.appMeta.put({ id: key, value: JSON.stringify(value) });
}

export async function loadExpenseCategories(): Promise<ExpenseCategory[]> {
  const categories = await readMeta<ExpenseCategory>(EXPENSE_CATEGORIES_META_KEY);
  if (categories.length > 0) return [...categories].sort((a, b) => a.name.localeCompare(b.name, "ar"));

  const now = Date.now();
  const seeded: ExpenseCategory[] = DEFAULT_EXPENSE_CATEGORY_NAMES.map((name, index) => ({
    id: `expense-cat-${index + 1}`,
    name,
    active: true,
    createdAt: now,
    updatedAt: now
  }));
  await writeMeta(EXPENSE_CATEGORIES_META_KEY, seeded);
  return seeded;
}

export async function saveExpenseCategory(input: { id?: string; name: string }): Promise<ExpenseCategory> {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new Error("اسم وجه الصرف مطلوب");
  if (name.length > 60) throw new Error("اسم وجه الصرف أطول من الحد المسموح");

  const categories = await readMeta<ExpenseCategory>(EXPENSE_CATEGORIES_META_KEY);
  const duplicate = categories.some((category) => category.name === name && category.id !== input.id);
  if (duplicate) throw new Error("وجه الصرف موجود بالفعل");

  const now = Date.now();
  const current = input.id ? categories.find((category) => category.id === input.id) : undefined;
  if (input.id && !current) throw new Error("وجه الصرف غير موجود");
  const next: ExpenseCategory = current
    ? { ...current, name, updatedAt: now }
    : { id: randomId(), name, active: true, createdAt: now, updatedAt: now };

  await writeMeta(
    EXPENSE_CATEGORIES_META_KEY,
    current ? categories.map((category) => (category.id === next.id ? next : category)) : [...categories, next]
  );
  await logAudit("settings", `${current ? "عدّل" : "أضاف"} وجه صرف «${name}»`);
  await markLocalChange();
  return next;
}

export async function setExpenseCategoryActive(id: string, active: boolean): Promise<void> {
  const categories = await readMeta<ExpenseCategory>(EXPENSE_CATEGORIES_META_KEY);
  const current = categories.find((category) => category.id === id);
  if (!current) throw new Error("وجه الصرف غير موجود");
  await writeMeta(
    EXPENSE_CATEGORIES_META_KEY,
    categories.map((category) => (category.id === id ? { ...category, active, updatedAt: Date.now() } : category))
  );
  await logAudit("settings", `${active ? "فعّل" : "عطّل"} وجه صرف «${current.name}»`);
  await markLocalChange();
}

export async function loadExpenses(): Promise<Expense[]> {
  const rows = await readMeta<Expense>(EXPENSES_META_KEY);
  return rows.sort((a, b) => b.spentAt - a.spentAt || b.createdAt - a.createdAt);
}

function assertAmount(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("مبلغ المصروف يجب أن يكون عددًا صحيحًا موجبًا");
  return value;
}

function assertSource(value: string): ExpenseSource {
  if (value !== "drawer" && value !== "safe") throw new Error("مصدر الصرف غير صالح");
  return value;
}

export async function saveExpense(input: ExpenseInput): Promise<Expense> {
  const categories = await readMeta<ExpenseCategory>(EXPENSE_CATEGORIES_META_KEY);
  const category = categories.find((item) => item.id === input.categoryId);
  if (!category) throw new Error("اختر وجه صرف صالحًا");
  if (!category.active) throw new Error("وجه الصرف معطّل؛ فعّله أو اختر غيره");
  const amountMinor = assertAmount(input.amountMinor);
  const source = assertSource(input.source);
  if (!Number.isFinite(input.spentAt) || input.spentAt <= 0) throw new Error("تاريخ المصروف غير صالح");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 300) : "";
  const session = await restoreSession();

  const expense: Expense = {
    id: randomId(),
    categoryId: category.id,
    categoryName: category.name,
    amountMinor,
    spentAt: input.spentAt,
    source,
    note,
    createdByName: session?.name ?? "",
    createdAt: Date.now()
  };
  await writeMeta(EXPENSES_META_KEY, [...(await readMeta<Expense>(EXPENSES_META_KEY)), expense]);
  await logAudit(
    "settings",
    `سجّل مصروف «${category.name}» بمبلغ ${(amountMinor / 100).toFixed(2)} — ${source === "drawer" ? "من الدرج" : "من الخزنة"}`
  );
  await markLocalChange();
  return expense;
}

export async function deleteExpense(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف مصروف");
  const expenses = await readMeta<Expense>(EXPENSES_META_KEY);
  const current = expenses.find((expense) => expense.id === id);
  if (!current) return;
  await writeMeta(EXPENSES_META_KEY, expenses.filter((expense) => expense.id !== id));
  await logAudit("settings", `حذف مصروف «${current.categoryName}» بمبلغ ${(current.amountMinor / 100).toFixed(2)}`);
  await markLocalChange();
}

export interface ExpenseTotals {
  count: number;
  totalMinor: number;
  drawerMinor: number;
  safeMinor: number;
}

export function summarizeExpenses(expenses: Expense[]): ExpenseTotals {
  let totalMinor = 0;
  let drawerMinor = 0;
  let safeMinor = 0;
  for (const expense of expenses) {
    totalMinor += expense.amountMinor;
    if (expense.source === "drawer") drawerMinor += expense.amountMinor;
    else safeMinor += expense.amountMinor;
  }
  return { count: expenses.length, totalMinor, drawerMinor, safeMinor };
}

export function expenseTotalsByCategory(expenses: Expense[]): { id: string; name: string; totalMinor: number; count: number }[] {
  const map = new Map<string, { id: string; name: string; totalMinor: number; count: number }>();
  for (const expense of expenses) {
    const row = map.get(expense.categoryId) ?? { id: expense.categoryId, name: expense.categoryName, totalMinor: 0, count: 0 };
    row.totalMinor += expense.amountMinor;
    row.count += 1;
    map.set(expense.categoryId, row);
  }
  return [...map.values()].sort((a, b) => b.totalMinor - a.totalMinor);
}
