import { DEFAULT_STORE_SETTINGS } from "../settings/storeSettings";

export const BACKUP_APP_ID = "drinks-coffee-pos";
export const BACKUP_FOLDER_KIND = "backupFolder";
export const BACKUP_FILE_KIND = "backupFile";
export const BACKUP_FORMAT = "drinks-coffee-pos-encrypted-backup";
export const BACKUP_FORMAT_VERSION = 1;
export const SNAPSHOT_FORMAT = "drinks-coffee-pos-snapshot";

export const BACKUP_STATE_KEY = "cloud-backup-state";
export const BACKUP_CONFIG_KEY = "cloud-backup-config";
export const BACKUP_KEY_CHECK_KEY = "cloud-backup-key-check";
export const BACKUP_DEVICE_KEY = "cloud-backup-device-id";
export const LOCAL_BACKUP_EXPORT_KEY = "local-backup-last-export-at";

// مفاتيح جهاز/جلسة لا يصح نسخها إلى السحابة أو استعادتها من نسخة قديمة.
export const BACKUP_RESERVED_META_KEYS = [
  BACKUP_STATE_KEY,
  BACKUP_CONFIG_KEY,
  BACKUP_KEY_CHECK_KEY,
  BACKUP_DEVICE_KEY,
  LOCAL_BACKUP_EXPORT_KEY,
  "sync-state",
  "sync-settings"
] as const;

export const BACKUP_TABLES = [
  "storeSettings",
  "inventoryItems",
  "drinkProducts",
  "coffeeWeightProducts",
  "invoices",
  "users",
  "auditLog",
  "appMeta"
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number];

export interface BackupState {
  hasPendingChanges: boolean;
  pendingChangeCount: number;
  lastLocalChangeAt: number | null;
  lastAttemptAt: number | null;
  lastBackupAt: number | null;
  lastError: string | null;
  lastWarning: string | null;
  lastUploadedFileId: string | null;
  pendingOperationId: string | null;
  reauthRequired: boolean;
}

export const EMPTY_BACKUP_STATE: BackupState = {
  hasPendingChanges: false,
  pendingChangeCount: 0,
  lastLocalChangeAt: null,
  lastAttemptAt: null,
  lastBackupAt: null,
  lastError: null,
  lastWarning: null,
  lastUploadedFileId: null,
  pendingOperationId: null,
  reauthRequired: false
};

export interface CloudConfig {
  folderId: string | null;
  folderName: string | null;
  accountEmail: string | null;
  accountName: string | null;
  connectedAt: number | null;
}

export const EMPTY_CLOUD_CONFIG: CloudConfig = {
  folderId: null,
  folderName: null,
  accountEmail: null,
  accountName: null,
  connectedAt: null
};

export interface BackupData {
  storeSettings: unknown[];
  inventoryItems: unknown[];
  drinkProducts: unknown[];
  coffeeWeightProducts: unknown[];
  invoices: unknown[];
  users: unknown[];
  auditLog: unknown[];
  appMeta: unknown[];
}

export interface BackupSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  formatVersion: number;
  appId: string;
  appVersion: string;
  schemaVersion: number;
  createdAt: number;
  deviceId: string;
  shopName: string;
  counts: Record<BackupTableName, number>;
  data: BackupData;
}

export interface EncryptedEnvelope {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  appId: string;
  appVersion: string;
  schemaVersion: number;
  createdAt: number;
  shopName: string;
  checksum: string;
  encryption: {
    algorithm: "AES-GCM";
    kdf: "PBKDF2";
    hash: "SHA-256";
    iterations: number;
    salt: string;
    iv: string;
  };
  payload: string;
}

export interface BackupFileInfo {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  webViewLink?: string;
}

export interface RestoreCandidate {
  file: BackupFileInfo;
  snapshot: BackupSnapshot;
  /** null = نسخة Snapshot JSON غير مشفرة؛ وإلا مظروف مشفر. */
  envelope: EncryptedEnvelope | null;
}

export interface RestorePreview {
  fileName: string;
  createdAt: number;
  shopName: string;
  appVersion: string;
  schemaVersion: number;
  counts: Record<BackupTableName, number>;
}

export interface PublicBackupSnapshot {
  initialized: boolean;
  state: BackupState;
  config: CloudConfig;
  online: boolean;
  auth: "disconnected" | "needs-reauth" | "connected";
  phase: "idle" | "backing-up" | "restoring";
  keyStatus: "none" | "locked" | "unlocked";
  googleConfigured: boolean;
  secureContext: boolean;
  folderUrl: string | null;
  shopName: string;
}

export const DEFAULT_PUBLIC_SNAPSHOT: PublicBackupSnapshot = {
  initialized: false,
  state: EMPTY_BACKUP_STATE,
  config: EMPTY_CLOUD_CONFIG,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  auth: "disconnected",
  phase: "idle",
  keyStatus: "none",
  googleConfigured: false,
  secureContext: typeof window === "undefined" ? false : window.isSecureContext,
  folderUrl: null,
  shopName: DEFAULT_STORE_SETTINGS.shopName
};

export class BackupError extends Error {
  code:
    | "not-configured"
    | "not-secure"
    | "auth"
    | "reauth"
    | "network"
    | "offline"
    | "bad-key"
    | "corrupt"
    | "incompatible"
    | "no-folder"
    | "no-key"
    | "restore-failed";

  constructor(code: BackupError["code"], message: string) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}

export function backupErrorMessage(error: unknown): string {
  if (error instanceof BackupError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "حدث خطأ غير متوقع";
}
