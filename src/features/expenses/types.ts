export type ExpenseSource = "drawer" | "safe";

export const EXPENSE_SOURCE_LABELS: Record<ExpenseSource, string> = {
  drawer: "من الدرج",
  safe: "من الخزنة"
};

export interface ExpenseCategory {
  id: string;
  name: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Expense {
  id: string;
  categoryId: string;
  categoryName: string;
  amountMinor: number;
  spentAt: number;
  source: ExpenseSource;
  note: string;
  createdByName: string;
  createdAt: number;
}

export interface ExpenseInput {
  categoryId: string;
  amountMinor: number;
  spentAt: number;
  source: ExpenseSource;
  note?: string;
}
