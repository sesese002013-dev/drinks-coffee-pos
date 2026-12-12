import { db, DB_SCHEMA_VERSION } from "../../db/db";
import { APP_VERSION } from "../../lib/version";
import {
  BACKUP_APP_ID,
  BACKUP_RESERVED_META_KEYS,
  BACKUP_TABLES,
  SNAPSHOT_FORMAT,
  BackupError,
  type BackupData,
  type BackupSnapshot,
  type BackupTableName
} from "./types";

function sortRows(rows: unknown[]): unknown[] {
  return [...rows].sort((a, b) => {
    const left = (a as { id?: unknown }).id;
    const right = (b as { id?: unknown }).id;
    return String(left ?? "").localeCompare(String(right ?? ""));
  });
}

function buildCounts(data: BackupData): Record<BackupTableName, number> {
  return {
    storeSettings: data.storeSettings.length,
    inventoryItems: data.inventoryItems.length,
    drinkProducts: data.drinkProducts.length,
    coffeeWeightProducts: data.coffeeWeightProducts.length,
    invoices: data.invoices.length,
    users: data.users.length,
    auditLog: data.auditLog.length,
    appMeta: data.appMeta.length
  };
}

function isReservedMetaId(id: unknown): boolean {
  return typeof id === "string" && (BACKUP_RESERVED_META_KEYS as readonly string[]).includes(id);
}

export async function createSnapshot(): Promise<BackupSnapshot> {
  const createdAt = Date.now();

  return db.transaction("r", db.tables, async () => {
    const [settings, inventory, drinks, coffees, invoices, users, audit, meta] = await Promise.all([
      db.storeSettings.toArray(),
      db.inventoryItems.toArray(),
      db.drinkProducts.toArray(),
      db.coffeeWeightProducts.toArray(),
      db.invoices.toArray(),
      db.users.toArray(),
      db.auditLog.toArray(),
      db.appMeta.toArray()
    ]);

    const deviceRow = meta.find((row) => row.id === "cloud-backup-device-id");
    const safeMeta = meta.filter((row) => !isReservedMetaId(row.id));
    const shopName = String((settings[0] as { shopName?: unknown } | undefined)?.shopName ?? "").trim()
      || "كافيه بدون اسم";

    const data: BackupData = {
      storeSettings: sortRows(settings),
      inventoryItems: sortRows(inventory),
      drinkProducts: sortRows(drinks),
      coffeeWeightProducts: sortRows(coffees),
      invoices: sortRows(invoices),
      users: sortRows(users),
      auditLog: sortRows(audit),
      appMeta: sortRows(safeMeta)
    };

    return {
      format: SNAPSHOT_FORMAT,
      formatVersion: 1,
      appId: BACKUP_APP_ID,
      appVersion: APP_VERSION,
      schemaVersion: DB_SCHEMA_VERSION,
      createdAt,
      deviceId: deviceRow?.value ?? "unknown-device",
      shopName,
      counts: buildCounts(data),
      data
    };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertString(value: unknown, message: string): string {
  if (typeof value !== "string" || !value.trim()) throw new BackupError("corrupt", message);
  return value;
}

function assertInteger(value: unknown, message: string, min = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < min) {
    throw new BackupError("corrupt", message);
  }
  return value as number;
}

function validateUserRows(rows: unknown[]): void {
  const usernames = new Set<string>();
  let activeManagers = 0;
  for (const row of rows) {
    if (!isRecord(row)) throw new BackupError("corrupt", "بيانات المستخدمين تالفة.");
    assertString(row.id, "معرّف مستخدم مفقود في النسخة.");
    const username = assertString(row.username, "اسم دخول مفقود في النسخة.").toLowerCase();
    if (usernames.has(username)) throw new BackupError("corrupt", "النسخة تحتوي اسم دخول مكررًا.");
    usernames.add(username);
    assertString(row.name, "اسم مستخدم مفقود في النسخة.");
    assertString(row.pinHash, "رمز مستخدم مفقود في النسخة.");
    assertString(row.pinSalt, "ملح رمز مستخدم مفقود في النسخة.");
    if (row.role !== "manager" && row.role !== "cashier") {
      throw new BackupError("corrupt", "دور مستخدم غير معروف في النسخة.");
    }
    if (typeof row.active !== "boolean") {
      throw new BackupError("corrupt", "حالة مستخدم غير صالحة في النسخة.");
    }
    if (row.role === "manager" && row.active) activeManagers += 1;
  }
  if (rows.length > 0 && activeManagers === 0) {
    throw new BackupError("corrupt", "النسخة لا تحتوي مديرًا نشطًا، ولن تُستعاد.");
  }
}

function validateInvoiceRows(rows: unknown[]): void {
  for (const row of rows) {
    if (!isRecord(row)) throw new BackupError("corrupt", "بيانات الفواتير تالفة.");
    assertString(row.id, "معرّف فاتورة مفقود.");
    assertInteger(row.number, "رقم فاتورة غير صالح.", 1);
    assertInteger(row.createdAt, "تاريخ فاتورة غير صالح.", 1);
    assertInteger(row.totalMinor, "إجمالي فاتورة غير صالح.");
    if (!Array.isArray(row.lines)) throw new BackupError("corrupt", "بنود فاتورة غير صالحة.");
  }
}

function validateCatalogRows(data: BackupData): void {
  for (const row of data.inventoryItems) {
    if (!isRecord(row)) throw new BackupError("corrupt", "بيانات المخزون تالفة.");
    assertString(row.id, "معرّف خامة مفقود.");
    assertString(row.name, "اسم خامة مفقود.");
    assertInteger(row.stockQuantity, "رصيد خامة غير صالح.");
    assertInteger(row.lowStockLevel, "حد تنبيه خامة غير صالح.");
  }
  for (const row of data.drinkProducts) {
    if (!isRecord(row)) throw new BackupError("corrupt", "بيانات المشروبات تالفة.");
    assertString(row.id, "معرّف مشروب مفقود.");
    assertString(row.name, "اسم مشروب مفقود.");
    assertInteger(row.priceMinor, "سعر مشروب غير صالح.");
    if (!Array.isArray(row.recipe)) throw new BackupError("corrupt", "وصفة مشروب غير صالحة.");
  }
  for (const row of data.coffeeWeightProducts) {
    if (!isRecord(row)) throw new BackupError("corrupt", "بيانات البن تالفة.");
    assertString(row.id, "معرّف بن مفقود.");
    assertString(row.name, "اسم بن مفقود.");
    assertInteger(row.pricePerKiloMinor, "سعر بن غير صالح.");
    assertString(row.inventoryItemId, "خامة بن مفقودة.");
  }
}

export function validateSnapshot(value: unknown): BackupSnapshot {
  if (!isRecord(value)) throw new BackupError("corrupt", "محتوى النسخة الاحتياطية غير صالح.");
  if (value.format !== SNAPSHOT_FORMAT || value.formatVersion !== 1) {
    throw new BackupError("incompatible", "صيغة النسخة الاحتياطية غير مدعومة.");
  }
  if (value.appId !== BACKUP_APP_ID) {
    throw new BackupError("incompatible", "النسخة الاحتياطية تخص تطبيقًا آخر.");
  }
  const schemaVersion = assertInteger(value.schemaVersion, "إصدار مخطط النسخة غير صالح.", 1);
  if (schemaVersion > DB_SCHEMA_VERSION) {
    throw new BackupError(
      "incompatible",
      `النسخة الاحتياطية أحدث من هذا التطبيق (مخطط ${schemaVersion} مقابل ${DB_SCHEMA_VERSION}). حدّث التطبيق أولًا.`
    );
  }
  const createdAt = assertInteger(value.createdAt, "تاريخ النسخة غير صالح.", 1);
  assertString(value.shopName, "اسم الكافيه مفقود في النسخة.");
  const dataValue = value.data;
  if (!isRecord(dataValue)) throw new BackupError("corrupt", "جداول النسخة الاحتياطية مفقودة.");

  const data = {} as BackupData;
  for (const table of BACKUP_TABLES) {
    const rows = dataValue[table];
    if (rows === undefined) {
      if (schemaVersion === DB_SCHEMA_VERSION) {
        throw new BackupError("corrupt", `جدول ${table} مفقود من النسخة الاحتياطية.`);
      }
      data[table] = [];
      continue;
    }
    if (!Array.isArray(rows)) {
      throw new BackupError("corrupt", `جدول ${table} غير صالح في النسخة الاحتياطية.`);
    }
    data[table] = table === "appMeta"
      ? rows.filter((row) => !(isRecord(row) && isReservedMetaId(row.id)))
      : rows;
  }

  for (const table of BACKUP_TABLES) {
    const rows = data[table];
    for (const row of rows) {
      if (!isRecord(row)) throw new BackupError("corrupt", `سجل غير صالح في جدول ${table}.`);
      if (typeof row.id !== "string" || !row.id) {
        throw new BackupError("corrupt", `سجل بلا معرّف في جدول ${table}.`);
      }
    }
  }

  if (data.storeSettings.length > 1) {
    throw new BackupError("corrupt", "النسخة تحتوي أكثر من سجل إعدادات.");
  }
  validateCatalogRows(data);
  validateUserRows(data.users);
  validateInvoiceRows(data.invoices);

  const counts = {} as Record<BackupTableName, number>;
  for (const table of BACKUP_TABLES) counts[table] = data[table].length;
  const declaredCounts = value.counts;
  if (isRecord(declaredCounts)) {
    for (const table of BACKUP_TABLES) {
      const declared = declaredCounts[table];
      if (declared !== undefined && declared !== counts[table]) {
        throw new BackupError("corrupt", "عدد سجلات النسخة لا يطابق محتواها.");
      }
    }
  }

  return {
    format: SNAPSHOT_FORMAT,
    formatVersion: 1,
    appId: BACKUP_APP_ID,
    appVersion: typeof value.appVersion === "string" ? value.appVersion : "unknown",
    schemaVersion,
    createdAt,
    deviceId: typeof value.deviceId === "string" ? value.deviceId : "unknown-device",
    shopName: value.shopName as string,
    counts,
    data
  };
}

export interface PreservedMeta {
  id: string;
  value: string;
}

export async function applySnapshot(
  snapshot: BackupSnapshot,
  preservedMeta: PreservedMeta[]
): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    for (const table of BACKUP_TABLES) {
      await db.table(table).clear();
    }

    for (const table of BACKUP_TABLES) {
      const rows = snapshot.data[table];
      if (rows.length > 0) {
        await db.table(table).bulkPut(rows);
      }
    }

    for (const entry of preservedMeta) {
      await db.appMeta.put(entry);
    }

    // التحقق داخل المعاملة نفسها: أي نقص يعني التراجع الكامل.
    for (const table of BACKUP_TABLES) {
      const expected = snapshot.data[table].length;
      if (table === "appMeta") {
        // appMeta = صفوف النسخة + مفاتيح جهاز/حالة محفوظة محليًا (cloud-backup-* وغيرها).
        for (const row of snapshot.data.appMeta) {
          const id = (row as { id: string }).id;
          if (!(await db.appMeta.get(id))) {
            throw new BackupError("restore-failed", `فشل التحقق من سجل ${id} في جدول appMeta بعد الاستعادة.`);
          }
        }
        for (const entry of preservedMeta) {
          const restored = await db.appMeta.get(entry.id);
          if (!restored || restored.value !== entry.value) {
            throw new BackupError("restore-failed", `فشل التحقق من حفظ ${entry.id} في جدول appMeta بعد الاستعادة.`);
          }
        }
        // لا سجلات زائدة: عدد السجلات = سجلات النسخة + المفاتيح المحفوظة الغير متضاربة.
        const snapshotIds = new Set(snapshot.data.appMeta.map((row) => (row as { id: string }).id));
        const preservedOnly = new Set(
          preservedMeta.map((entry) => entry.id).filter((id) => !snapshotIds.has(id))
        );
        const actual = await db.appMeta.count();
        if (actual !== expected + preservedOnly.size) {
          throw new BackupError("restore-failed", `فشل التحقق من جدول appMeta بعد الاستعادة.`);
        }
        continue;
      }
      const actual = await db.table(table).count();
      if (actual !== expected) {
        throw new BackupError("restore-failed", `فشل التحقق من جدول ${table} بعد الاستعادة.`);
      }
    }

    const activeManagers = await db.users.filter((user) => user.role === "manager" && user.active).count();
    if (activeManagers === 0) {
      throw new BackupError("restore-failed", "النسخة لا تحتوي مديرًا نشطًا، وتم التراجع عن الاستعادة.");
    }
  });
}
