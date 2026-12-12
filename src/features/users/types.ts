export type UserRole = "manager" | "cashier";
export type PinAlgorithm = "pbkdf2" | "sha256";

export type PermissionKey = "products" | "recipes" | "inventory" | "reports" | "invoices";

export interface PermissionOption {
  key: PermissionKey;
  label: string;
  description: string;
}

export const PERMISSION_OPTIONS: PermissionOption[] = [
  { key: "products", label: "المنتجات", description: "إضافة وتعديل وحذف المنتجات والأسعار" },
  { key: "recipes", label: "الوصفات", description: "تعديل مكونات المشروبات وكمياتها" },
  { key: "inventory", label: "المخزون", description: "إدارة الخامات والأرصدة" },
  { key: "invoices", label: "الفواتير", description: "عرض الفواتير وإعادة طباعة الإيصال" },
  { key: "reports", label: "التقارير", description: "عرض المبيعات والأصناف حسب الفترة" }
];

export const DEFAULT_CASHIER_PERMISSIONS: PermissionKey[] = ["invoices"];

export interface User {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  pinSalt: string;
  pinHash: string;
  pinAlgo?: PinAlgorithm;
  permissions?: PermissionKey[];
  active: boolean;
  createdAt: number;
}

export interface SessionUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  permissions: PermissionKey[];
}

export const ROLE_LABELS: Record<UserRole, string> = {
  manager: "مدير",
  cashier: "كاشير"
};

export const DEFAULT_LOGINS = [
  { role: "manager" as UserRole, username: "manager", pin: "1234" },
  { role: "cashier" as UserRole, username: "cashier", pin: "1111" }
];

const PERMISSION_KEYS = new Set<string>(PERMISSION_OPTIONS.map((option) => option.key));

export function isPermissionKey(value: unknown): value is PermissionKey {
  return typeof value === "string" && PERMISSION_KEYS.has(value);
}

export function permissionsForUser(user: Pick<User, "role" | "permissions">): PermissionKey[] {
  if (user.role === "manager") return [];
  return (user.permissions ?? DEFAULT_CASHIER_PERMISSIONS).filter(isPermissionKey);
}

export function permissionLabels(permissions: PermissionKey[]): string[] {
  return PERMISSION_OPTIONS.filter((option) => permissions.includes(option.key)).map((option) => option.label);
}
