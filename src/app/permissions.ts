export type UserRole = "manager" | "cashier";

export function canManageStoreSettings(role: UserRole): boolean {
  return role === "manager";
}
