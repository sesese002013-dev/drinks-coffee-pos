export type AuditCategory = "invoice" | "product" | "recipe" | "inventory" | "user" | "settings";

export interface AuditEntry {
  id: string;
  createdAt: number;
  userId: string;
  userName: string;
  category: AuditCategory;
  summary: string;
}

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  invoice: "بيع وفواتير",
  product: "منتجات",
  recipe: "وصفات",
  inventory: "مخزون",
  user: "مستخدمون",
  settings: "إعدادات"
};

export const AUDIT_CATEGORY_OPTIONS: { key: AuditCategory; label: string }[] = [
  { key: "invoice", label: "بيع وفواتير" },
  { key: "product", label: "منتجات" },
  { key: "recipe", label: "وصفات" },
  { key: "inventory", label: "مخزون" },
  { key: "user", label: "مستخدمون" },
  { key: "settings", label: "إعدادات" }
];
