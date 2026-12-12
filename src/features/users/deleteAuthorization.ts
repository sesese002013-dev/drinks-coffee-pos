import { db } from "../../db/db";
import type { SessionUser } from "./types";
import { hashPin, restoreSession } from "./userRepo";

export const DELETE_AUTH_ERROR = "رمز / باسوورد الأدمن غير صحيح؛ لم يتم الحذف";
export const DELETE_LOGIN_ERROR = "يجب تسجيل الدخول لتنفيذ الحذف";

export async function verifyAdminPin(adminPin: string | undefined | null): Promise<boolean> {
  const candidate = (adminPin ?? "").trim(); if (!candidate) return false;
  const managers = await db.users.filter((user) => user.role === "manager" && user.active).toArray();
  for (const manager of managers) {
    try {
      const hash = await hashPin(candidate, manager.pinSalt, manager.pinAlgo ?? "pbkdf2");
      if (hash === manager.pinHash) return true;
    } catch { /* try other active manager */ }
  }
  return false;
}

export async function requireDeletePermission(adminPin?: string, action = "الحذف"): Promise<SessionUser> {
  const session = await restoreSession(); if (!session) throw new Error(DELETE_LOGIN_ERROR);
  if (session.role === "manager") return session;
  const ok = await verifyAdminPin(adminPin); if (!ok) throw new Error(`${action}: ${DELETE_AUTH_ERROR}`);
  return session;
}

export async function canBypassAdminDeletePin(): Promise<boolean> { const session=await restoreSession(); return session?.role === "manager"; }
