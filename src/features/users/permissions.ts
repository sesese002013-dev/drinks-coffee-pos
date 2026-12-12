import type { PermissionKey, SessionUser } from "./types";

const MANAGER_ONLY = new Set(["users", "settings", "audit", "expenses"]);
const PERMISSION_ROUTES = new Set<string>(["products", "recipes", "inventory", "reports", "invoices"]);

export function canAccessRoute(user: SessionUser, routeId: string): boolean {
  if (routeId === "sales") return true;
  if (routeId === "customers" || routeId === "suppliers") return true;
  if (user.role === "manager") return true;
  if (MANAGER_ONLY.has(routeId)) return false;
  if (!PERMISSION_ROUTES.has(routeId)) return false;
  return user.permissions.includes(routeId as PermissionKey);
}
