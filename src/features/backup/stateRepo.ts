import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import {
  BACKUP_CONFIG_KEY,
  BACKUP_DEVICE_KEY,
  BACKUP_KEY_CHECK_KEY,
  LOCAL_BACKUP_EXPORT_KEY,
  BACKUP_STATE_KEY,
  EMPTY_BACKUP_STATE,
  EMPTY_CLOUD_CONFIG,
  type BackupState,
  type CloudConfig
} from "./types";

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanState(value: Partial<BackupState> | undefined): BackupState {
  return {
    hasPendingChanges: value?.hasPendingChanges === true,
    pendingChangeCount: Number.isSafeInteger(value?.pendingChangeCount)
      ? Math.max(0, value!.pendingChangeCount!)
      : 0,
    lastLocalChangeAt: numberOrNull(value?.lastLocalChangeAt),
    lastAttemptAt: numberOrNull(value?.lastAttemptAt),
    lastBackupAt: numberOrNull(value?.lastBackupAt),
    lastError: typeof value?.lastError === "string" ? value.lastError : null,
    lastWarning: typeof value?.lastWarning === "string" ? value.lastWarning : null,
    lastUploadedFileId: typeof value?.lastUploadedFileId === "string" ? value.lastUploadedFileId : null,
    pendingOperationId: typeof value?.pendingOperationId === "string" ? value.pendingOperationId : null,
    reauthRequired: value?.reauthRequired === true
  };
}

function cleanConfig(value: Partial<CloudConfig> | undefined): CloudConfig {
  return {
    folderId: typeof value?.folderId === "string" && value.folderId ? value.folderId : null,
    folderName: typeof value?.folderName === "string" ? value.folderName : null,
    accountEmail: typeof value?.accountEmail === "string" ? value.accountEmail : null,
    accountName: typeof value?.accountName === "string" ? value.accountName : null,
    connectedAt: numberOrNull(value?.connectedAt)
  };
}

export async function loadBackupState(): Promise<BackupState> {
  const row = await db.appMeta.get(BACKUP_STATE_KEY);
  if (!row) return { ...EMPTY_BACKUP_STATE };
  try {
    return cleanState(JSON.parse(row.value) as Partial<BackupState>);
  } catch {
    return { ...EMPTY_BACKUP_STATE };
  }
}

export async function saveBackupState(state: BackupState): Promise<void> {
  await db.appMeta.put({ id: BACKUP_STATE_KEY, value: JSON.stringify(state) });
}

export async function loadCloudConfig(): Promise<CloudConfig> {
  const row = await db.appMeta.get(BACKUP_CONFIG_KEY);
  if (!row) return { ...EMPTY_CLOUD_CONFIG };
  try {
    return cleanConfig(JSON.parse(row.value) as Partial<CloudConfig>);
  } catch {
    return { ...EMPTY_CLOUD_CONFIG };
  }
}

export async function saveCloudConfig(config: CloudConfig): Promise<void> {
  await db.appMeta.put({ id: BACKUP_CONFIG_KEY, value: JSON.stringify(config) });
}

export async function clearCloudConfig(): Promise<void> {
  await saveCloudConfig({ ...EMPTY_CLOUD_CONFIG });
}

export async function getBackupKeyVerifier(): Promise<string | null> {
  const row = await db.appMeta.get(BACKUP_KEY_CHECK_KEY);
  return row?.value ?? null;
}

export async function saveBackupKeyVerifier(value: string): Promise<void> {
  await db.appMeta.put({ id: BACKUP_KEY_CHECK_KEY, value });
}

export async function getBackupDeviceId(): Promise<string> {
  const row = await db.appMeta.get(BACKUP_DEVICE_KEY);
  if (row?.value) return row.value;
  const deviceId = `device-${randomId()}`;
  await db.appMeta.put({ id: BACKUP_DEVICE_KEY, value: deviceId });
  return deviceId;
}

export async function ensureBackupState(): Promise<BackupState> {
  const existing = await db.appMeta.get(BACKUP_STATE_KEY);
  if (existing) return loadBackupState();

  // أول تشغيل بعد إضافة النظام: البيانات الموجودة أصلًا لم تُنسخ بعد.
  const initial: BackupState = {
    ...EMPTY_BACKUP_STATE,
    hasPendingChanges: true,
    pendingChangeCount: 1,
    lastLocalChangeAt: Date.now(),
    pendingOperationId: `op-${randomId()}`
  };
  await saveBackupState(initial);
  return initial;
}

function notifyLocalChange(state: BackupState): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("cafe-backup-local-change", { detail: state }));
}

let changeQueue: Promise<void> = Promise.resolve();

// تُستدعى بعد نجاح أي كتابة محلية. لا تُفشل العملية الأصلية إذا تعذر تحديث الحالة.
export function markLocalChange(): Promise<void> {
  const task = changeQueue.then(async () => {
    try {
      const state = await loadBackupState();
      const next: BackupState = {
        ...state,
        hasPendingChanges: true,
        pendingChangeCount: Math.max(1, state.pendingChangeCount + 1),
        lastLocalChangeAt: Date.now(),
        pendingOperationId: state.pendingOperationId ?? `op-${randomId()}`,
        lastError: null,
        lastWarning: null
      };
      await saveBackupState(next);
      notifyLocalChange(next);
    } catch (error) {
      console.warn("تعذر تحديث حالة النسخ الاحتياطي", error);
    }
  });
  changeQueue = task.catch(() => undefined);
  return task;
}


export async function getLocalBackupLastExportedSnapshotAt(): Promise<number | null> {
  const row = await db.appMeta.get(LOCAL_BACKUP_EXPORT_KEY);
  if (!row) return null;
  const value = Number(row.value);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export async function markLocalBackupExported(snapshotCreatedAt: number): Promise<void> {
  const value = Number.isFinite(snapshotCreatedAt) && snapshotCreatedAt > 0 ? snapshotCreatedAt : Date.now();
  await db.appMeta.put({ id: LOCAL_BACKUP_EXPORT_KEY, value: String(value) });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("cafe-daily-backup-status-change"));
  }
}
