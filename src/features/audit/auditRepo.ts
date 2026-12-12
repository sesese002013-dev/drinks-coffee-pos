import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { getAuditActor } from "./actor";
import type { AuditCategory, AuditEntry } from "./types";

// السجل لا يجب أن يُفشل العملية الأساسية إن تعذرت كتابته.
export async function logAudit(category: AuditCategory, summary: string): Promise<void> {
  const actor = getAuditActor();
  if (!actor) return;

  try {
    await db.auditLog.put({
      id: randomId(),
      createdAt: Date.now(),
      userId: actor.id,
      userName: actor.name,
      category,
      summary
    });

    const count = await db.auditLog.count();
    if (count > 300) {
      const oldest = await db.auditLog.orderBy("createdAt").limit(count - 300).primaryKeys();
      await db.auditLog.bulkDelete(oldest);
    }
  } catch (error) {
    console.warn("تعذر كتابة سجل النشاط", error);
  }
}

export async function loadAuditEntries(limit = 300): Promise<AuditEntry[]> {
  const entries = await db.auditLog.orderBy("createdAt").reverse().limit(limit).toArray();
  return entries;
}
