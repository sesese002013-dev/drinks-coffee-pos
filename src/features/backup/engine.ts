import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { APP_VERSION } from "../../lib/version";
import { loadStoreSettings } from "../settings/storeSettingsRepo";
import { clearSession } from "../users/userRepo";
import {
  createKeyVerifier,
  decryptEnvelope,
  encryptSnapshot,
  isCryptoAvailable,
  normalizePassphrase,
  validateNewPassphrase,
  verifyKeyVerifier
} from "./crypto";
import { downloadTextFile } from "./download";
import {
  backupFileName,
  deleteBackupFile,
  downloadBackupText,
  ensureBackupFolder,
  findFileByOperationKey,
  folderWebUrl,
  listBackupFiles,
  planRetention,
  uploadBackup,
  verifyUploadedFile
} from "./driveApi";
import {
  connectGoogle,
  disconnectGoogleAuth,
  fetchGoogleAccountInfo,
  getValidAccessToken,
  isGoogleConfigured,
  isSecureEnvironment
} from "./googleAuth";
import { applySnapshot, createSnapshot, validateSnapshot } from "./snapshot";
import {
  ensureBackupState,
  getBackupDeviceId,
  getBackupKeyVerifier,
  loadBackupState,
  markLocalBackupExported,
  loadCloudConfig,
  saveBackupKeyVerifier,
  saveBackupState,
  saveCloudConfig,
  clearCloudConfig
} from "./stateRepo";
import {
  BACKUP_CONFIG_KEY,
  BACKUP_RESERVED_META_KEYS,
  BACKUP_DEVICE_KEY,
  BACKUP_KEY_CHECK_KEY,
  BACKUP_STATE_KEY,
  BackupError,
  DEFAULT_PUBLIC_SNAPSHOT,
  EMPTY_BACKUP_STATE,
  SNAPSHOT_FORMAT,
  backupErrorMessage,
  type BackupFileInfo,
  type BackupSnapshot,
  type BackupState,
  type CloudConfig,
  type PublicBackupSnapshot,
  type RestoreCandidate
} from "./types";

export interface BackupResult {
  ok: boolean;
  error?: string;
  fileId?: string;
  skipped?: boolean;
}

export interface ConnectResult extends BackupResult {
  backedUp: boolean;
  needsKey?: boolean;
}

export interface RestoreResult extends BackupResult {
  safetyDownloaded?: boolean;
}

const DEFAULT_DEBOUNCE_MS = (() => {
  const raw = Number(import.meta.env.VITE_BACKUP_DEBOUNCE_MS ?? 90_000);
  return Number.isFinite(raw) ? Math.max(1_000, raw) : 90_000;
})();

let cached: PublicBackupSnapshot = {
  ...DEFAULT_PUBLIC_SNAPSHOT,
  googleConfigured: isGoogleConfigured(),
  secureContext: isSecureEnvironment()
};
const listeners = new Set<() => void>();
let initPromise: Promise<void> | null = null;
let listenersAttached = false;
let currentJob: Promise<BackupResult> | null = null;
let debounceTimer: number | null = null;
let retryTimer: number | null = null;
let retryAttempt = 0;
let sessionPassphrase: string | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

function update(patch: Partial<PublicBackupSnapshot>): void {
  cached = { ...cached, ...patch };
  emit();
}

function setPhase(phase: PublicBackupSnapshot["phase"]): void {
  if (cached.phase === phase) return;
  update({ phase });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function errorText(error: unknown): string {
  return backupErrorMessage(error);
}

async function refresh(suppressAuthChange = false): Promise<void> {
  const [state, config, verifierText, settings] = await Promise.all([
    loadBackupState(),
    loadCloudConfig(),
    getBackupKeyVerifier(),
    loadStoreSettings().catch(() => null)
  ]);
  const token = getValidAccessToken();
  const auth: PublicBackupSnapshot["auth"] = token
    ? "connected"
    : config.folderId
      ? "needs-reauth"
      : "disconnected";
  const keyStatus: PublicBackupSnapshot["keyStatus"] = !verifierText
    ? "none"
    : sessionPassphrase
      ? "unlocked"
      : "locked";

  const next: PublicBackupSnapshot = {
    ...cached,
    initialized: true,
    state,
    config,
    auth: suppressAuthChange && cached.auth === "connected" ? "connected" : auth,
    keyStatus,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    googleConfigured: isGoogleConfigured(),
    secureContext: isSecureEnvironment(),
    folderUrl: folderWebUrl(config.folderId),
    shopName: settings?.shopName?.trim() || cached.shopName
  };
  cached = next;
  emit();
}

async function persistFailure(error: unknown, markReauth = false): Promise<void> {
  const state = await loadBackupState();
  const code = error instanceof BackupError ? error.code : "network";
  await saveBackupState({
    ...state,
    lastAttemptAt: Date.now(),
    lastError: errorText(error),
    reauthRequired: markReauth || code === "reauth" || code === "auth"
  });
}

async function savePending(patch: Partial<BackupState> = {}): Promise<BackupState> {
  const current = await loadBackupState();
  const next: BackupState = {
    ...current,
    ...patch,
    hasPendingChanges: true,
    pendingChangeCount: Math.max(1, patch.pendingChangeCount ?? current.pendingChangeCount),
    lastLocalChangeAt: patch.lastLocalChangeAt ?? current.lastLocalChangeAt ?? Date.now(),
    pendingOperationId: patch.pendingOperationId ?? current.pendingOperationId ?? `op-${randomId()}`
  };
  await saveBackupState(next);
  return next;
}

function clearDebounce(): void {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

function clearRetry(): void {
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleAutoBackup(delay = DEFAULT_DEBOUNCE_MS): void {
  clearDebounce();
  if (
    !cached.initialized ||
    cached.phase !== "idle" ||
    !cached.state.hasPendingChanges ||
    cached.auth !== "connected" ||
    cached.keyStatus !== "unlocked" ||
    !cached.config.folderId ||
    (typeof navigator !== "undefined" && !navigator.onLine)
  ) {
    return;
  }
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null;
    void backupNow("auto");
  }, delay);
}

function scheduleRetry(): void {
  clearRetry();
  if (
    cached.auth !== "connected" ||
    cached.keyStatus !== "unlocked" ||
    !cached.config.folderId ||
    (typeof navigator !== "undefined" && !navigator.onLine)
  ) {
    return;
  }
  const delays = [30, 60, 120, 240, 300];
  const seconds = delays[Math.min(retryAttempt, delays.length - 1)];
  retryAttempt += 1;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void backupNow("auto");
  }, seconds * 1000);
}

function attachListeners(): void {
  if (listenersAttached || typeof window === "undefined") return;
  listenersAttached = true;

  window.addEventListener("online", () => {
    void refresh().then(() => scheduleAutoBackup(3_000));
  });
  window.addEventListener("offline", () => {
    void refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refresh().then(() => scheduleAutoBackup(2_000));
    }
  });
  window.addEventListener("cafe-backup-local-change", ((event: Event) => {
    const detail = (event as CustomEvent<BackupState>).detail;
    if (detail) update({ state: detail });
    void refresh().then(() => scheduleAutoBackup(DEFAULT_DEBOUNCE_MS));
  }) as EventListener);
}

export function initializeCloudBackup(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await ensureBackupState();
    await getBackupDeviceId();
    await refresh();
    attachListeners();
    scheduleAutoBackup(3_000);
  })().catch((error) => {
    initPromise = null;
    throw error;
  });
  return initPromise;
}

export function subscribeCloudBackup(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCloudBackupSnapshot(): PublicBackupSnapshot {
  return cached;
}

export async function setupOrUnlockPassphrase(passphrase: string): Promise<void> {
  const clean = validateNewPassphrase(passphrase);
  if (!isCryptoAvailable()) {
    throw new BackupError("not-secure", "التشفير يحتاج HTTPS أو localhost.");
  }
  const existing = await getBackupKeyVerifier();
  if (existing) {
    const ok = await verifyKeyVerifier(existing, clean);
    if (!ok) throw new BackupError("bad-key", "مفتاح الاستعادة غير صحيح.");
  } else {
    await saveBackupKeyVerifier(await createKeyVerifier(clean));
  }
  sessionPassphrase = clean;
  await refresh();
  scheduleAutoBackup(2_000);
}

export async function unlockBackupPassphrase(passphrase: string): Promise<boolean> {
  const existing = await getBackupKeyVerifier();
  if (!existing) throw new BackupError("no-key", "لم يتم إعداد مفتاح استعادة على هذا الجهاز.");
  const ok = await verifyKeyVerifier(existing, passphrase);
  if (!ok) return false;
  sessionPassphrase = normalizePassphrase(passphrase);
  await refresh();
  scheduleAutoBackup(2_000);
  return true;
}

export function lockBackupPassphrase(): void {
  sessionPassphrase = null;
  clearDebounce();
  void refresh();
}

export async function connectCloudBackup(): Promise<ConnectResult> {
  if (!cached.initialized) await initializeCloudBackup();

  try {
    const token = await connectGoogle();
    const account = await fetchGoogleAccountInfo(token);
    const settings = await loadStoreSettings();
    const previous = await loadCloudConfig();
    const folder = await ensureBackupFolder(previous.folderId, settings.shopName);
    const config: CloudConfig = {
      ...previous,
      folderId: folder.id,
      folderName: folder.name,
      accountEmail: account.email,
      accountName: account.name,
      connectedAt: Date.now()
    };
    await saveCloudConfig(config);
    await refresh();

    if (!sessionPassphrase) {
      return { ok: true, backedUp: false, needsKey: true };
    }

    const result = await backupNow("connect");
    return { ...result, backedUp: result.ok, needsKey: false };
  } catch (error) {
    await persistFailure(error);
    await refresh();
    return { ok: false, error: errorText(error), backedUp: false };
  }
}

export async function disconnectCloudBackup(): Promise<void> {
  disconnectGoogleAuth();
  clearDebounce();
  clearRetry();
  retryAttempt = 0;
  await clearCloudConfig();
  const state = await loadBackupState();
  await saveBackupState({
    ...state,
    lastError: null,
    lastWarning: "تم فصل Google Drive. لن تُرفع نسخ جديدة، وملفات Drive السابقة لم تُحذف.",
    reauthRequired: false
  });
  await refresh();
}

async function runBackup(reason: "manual" | "auto" | "connect"): Promise<BackupResult> {
  if (!cached.initialized) await initializeCloudBackup();
  clearRetry();
  clearDebounce();

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const message = "لا يوجد اتصال بالإنترنت. بقيت التغييرات معلقة وستُرفع عند عودة الاتصال.";
    if (reason === "manual") await persistFailure(new BackupError("offline", message));
    await refresh();
    return { ok: false, error: message };
  }

  const config = await loadCloudConfig();
  if (!config.folderId) {
    const message = "اربط Google Drive أولًا من إعدادات الكافيه.";
    if (reason === "manual") await persistFailure(new BackupError("no-folder", message));
    await refresh();
    return { ok: false, error: message };
  }
  if (!getValidAccessToken()) {
    const message = "انتهت صلاحية اتصال Google. أعد الربط لرفع النسخ المعلقة.";
    await persistFailure(new BackupError("reauth", message), true);
    await refresh();
    return { ok: false, error: message };
  }
  if (!sessionPassphrase) {
    const message = "أدخل مفتاح الاستعادة أولًا لتشفير النسخة.";
    if (reason === "manual") await persistFailure(new BackupError("no-key", message));
    await refresh();
    return { ok: false, error: message };
  }

  const startedAt = Date.now();
  const startedState = await loadBackupState();
  await saveBackupState({ ...startedState, lastAttemptAt: startedAt });
  setPhase("backing-up");

  try {
    const snapshot = await createSnapshot();
    const encrypted = await encryptSnapshot(snapshot, sessionPassphrase);
    const folder = await ensureBackupFolder(config.folderId, snapshot.shopName);
    if (folder.id !== config.folderId || folder.name !== config.folderName) {
      await saveCloudConfig({ ...config, folderId: folder.id, folderName: folder.name });
    }

    const operationId = startedState.pendingOperationId ?? `op-${randomId()}`;
    const operationKey = `${operationId}:${encrypted.envelope.checksum}`;
    const expectedSize = new Blob([encrypted.text], { type: "application/json" }).size;

    let uploaded: BackupFileInfo | null = await findFileByOperationKey(folder.id, operationKey);
    if (uploaded && uploaded.size !== expectedSize) {
      await deleteBackupFile(uploaded.id);
      uploaded = null;
    }
    if (!uploaded) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 90_000);
      try {
        uploaded = await uploadBackup({
          folderId: folder.id,
          fileName: backupFileName(snapshot.createdAt),
          encryptedText: encrypted.text,
          operationKey,
          schemaVersion: snapshot.schemaVersion,
          appVersion: APP_VERSION,
          signal: controller.signal
        });
      } finally {
        window.clearTimeout(timeout);
      }
    }

    const verified = await verifyUploadedFile(uploaded.id, expectedSize, encrypted.text);
    if (verified.size !== expectedSize) {
      throw new BackupError("network", "حجم ملف النسخة على Drive لا يطابق ما تم رفعه. ستبقى معلقة.");
    }

    const latest = await loadBackupState();
    const changedDuring = latest.lastLocalChangeAt !== null && latest.lastLocalChangeAt > snapshot.createdAt;
    const successState: BackupState = {
      ...latest,
      hasPendingChanges: changedDuring,
      pendingChangeCount: changedDuring ? 1 : 0,
      lastAttemptAt: Date.now(),
      lastBackupAt: Date.now(),
      lastError: null,
      lastWarning: null,
      lastUploadedFileId: verified.id,
      pendingOperationId: changedDuring ? (latest.pendingOperationId ?? `op-${randomId()}`) : null,
      reauthRequired: false
    };
    await saveBackupState(successState);

    // التنظيف لا يبطل نجاح الرفع.
    try {
      const files = await listBackupFiles(folder.id);
      const plan = planRetention(files);
      for (const fileId of plan.deleteIds) {
        await deleteBackupFile(fileId);
      }
    } catch (cleanupError) {
      const withWarning = await loadBackupState();
      await saveBackupState({
        ...withWarning,
        lastWarning: `تم رفع النسخة بنجاح، لكن تعذر حذف النسخ القديمة: ${errorText(cleanupError)}`
      });
    }

    retryAttempt = 0;
    setPhase("idle");
    await refresh();
    if (changedDuring) scheduleAutoBackup(2_000);
    return { ok: true, fileId: verified.id };
  } catch (error) {
    await persistFailure(error);
    setPhase("idle");
    await refresh();
    scheduleRetry();
    return { ok: false, error: errorText(error) };
  }
}

export function backupNow(reason: "manual" | "auto" | "connect" = "manual"): Promise<BackupResult> {
  if (currentJob) return currentJob;
  const job = runBackup(reason).finally(() => {
    currentJob = null;
  });
  currentJob = job;
  return job;
}

export async function listCloudBackups(): Promise<BackupFileInfo[]> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new BackupError("offline", "لا يوجد اتصال بالإنترنت لعرض النسخ السحابية.");
  }
  const config = await loadCloudConfig();
  if (!config.folderId) {
    throw new BackupError("no-folder", "اربط Google Drive أولًا لعرض النسخ.");
  }
  const folder = await ensureBackupFolder(config.folderId, cached.shopName);
  if (folder.id !== config.folderId) {
    await saveCloudConfig({ ...config, folderId: folder.id, folderName: folder.name });
    await refresh();
  }
  return listBackupFiles(folder.id);
}

export async function prepareRestore(
  file: BackupFileInfo,
  passphrase?: string
): Promise<RestoreCandidate> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new BackupError("offline", "لا يوجد اتصال بالإنترنت لتنزيل النسخة.");
  }

  const text = await downloadBackupText(file.id);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError("corrupt", "النسخة الاحتياطية ليست ملفًا صالحًا.");
  }

  // نسخة غير مشفرة: Snapshot مباشر. لا نطلب مفتاحًا ولا نشغل فك التشفير.
  if (isRecord(parsed) && parsed.format === SNAPSHOT_FORMAT) {
    const snapshot = validateSnapshot(parsed);
    return { file, snapshot, envelope: null };
  }

  const clean = passphrase ? normalizePassphrase(passphrase) : sessionPassphrase;
  if (!clean) throw new BackupError("no-key", "هذا الملف مشفر. أدخل مفتاح الاستعادة لفحصه.");

  const { snapshot: raw, envelope } = await decryptEnvelope(text, clean);
  const snapshot = validateSnapshot(raw);

  if (
    envelope.createdAt !== snapshot.createdAt ||
    envelope.schemaVersion !== snapshot.schemaVersion ||
    envelope.shopName !== snapshot.shopName ||
    envelope.appVersion !== snapshot.appVersion
  ) {
    throw new BackupError("corrupt", "بيانات النسخة لا تطابق محتواها. تم رفضها.");
  }

  // مفتاح صحيح لنسخة سليمة: يمكن استخدامه لهذه الجلسة.
  sessionPassphrase = clean;
  await refresh();
  return { file, snapshot, envelope };
}

async function preservedMetaRows(): Promise<{ id: string; value: string }[]> {
  const reserved = new Set<string>(BACKUP_RESERVED_META_KEYS);
  const rows = await db.appMeta.toArray();
  return rows
    .filter((row) => reserved.has(row.id))
    .map((row) => ({ id: row.id, value: String(row.value ?? "") }));
}


// ========= نسخة ملف محلية (مشفرة) — بديل يدوي دون Google Drive =========

export async function exportPlainLocalBackupFile(): Promise<void> {
  // نسخة JSON مباشرة من Snapshot، غير مشفرة. لا تتطلب مفتاحًا ولا Web Crypto ولا HTTPS ولا Google.
  const snapshot = await createSnapshot();
  downloadTextFile(JSON.stringify(snapshot, null, 2), plainSnapshotFileName(snapshot.createdAt));
  await markLocalBackupExported(snapshot.createdAt);
}

export type PlainLocalShareResult = "shared" | "downloaded" | "cancelled";

function plainSnapshotFileName(createdAt = Date.now()): string {
  const stamp = new Date(createdAt).toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `cafe-local-backup-${stamp}.json`;
}

function isShareAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export async function sharePlainLocalBackupFile(): Promise<PlainLocalShareResult> {
  const snapshot = await createSnapshot();
  const json = JSON.stringify(snapshot, null, 2);
  const fileName = plainSnapshotFileName(snapshot.createdAt);
  const snapshotCreatedAt = snapshot.createdAt;

  const markExported = async () => { await markLocalBackupExported(snapshotCreatedAt); };
  const downloadFallback = async (): Promise<PlainLocalShareResult> => {
    downloadTextFile(json, fileName);
    await markExported();
    return "downloaded";
  };

  if (typeof navigator === "undefined" || typeof File === "undefined" || !navigator.share) {
    return downloadFallback();
  }

  const file = new File([json], fileName, { type: "application/json" });
  let canShareFiles = true;
  if (navigator.canShare) {
    try { canShareFiles = navigator.canShare({ files: [file] }); } catch { canShareFiles = false; }
  }

  if (!canShareFiles) return downloadFallback();

  try {
    await navigator.share({
      files: [file],
      title: "Café App Backups",
      text: "نسخة احتياطية JSON غير مشفرة من قاعدة البيانات المحلية."
    });
    await markExported();
    return "shared";
  } catch (error) {
    if (isShareAbort(error)) return "cancelled";
    // إن كان المتصفح لا يستطيع مشاركة الملفات رغم وجود API، نرجع للتنزيل المباشر.
    return downloadFallback();
  }
}

export async function exportLocalBackupFile(): Promise<void> {
  const clean = sessionPassphrase;
  if (!clean) throw new BackupError("no-key", "أدخل مفتاح الاستعادة أولًا لتشفير النسخة المحلية.");
  if (!isCryptoAvailable()) throw new BackupError("not-secure", "التشفير يحتاج HTTPS أو localhost.");

  const snapshot = await createSnapshot();
  const encrypted = await encryptSnapshot(snapshot, clean);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadTextFile(encrypted.text, `cafe-local-backup-${stamp}.json.enc`);
}

export async function prepareLocalRestoreFile(
  file: File,
  passphrase?: string
): Promise<RestoreCandidate> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new BackupError("corrupt", "تعذر قراءة ملف النسخة.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError("corrupt", "النسخة الاحتياطية ليست ملفًا صالحًا.");
  }

  const fileInfo = {
    id: `local-${file.name}`,
    name: file.name,
    size: file.size,
    createdTime: new Date(file.lastModified || Date.now()).toISOString()
  };

  // نسخة محلية غير مشفرة: Snapshot مباشر. لا يلزم مفتاح أو Web Crypto أو HTTPS.
  if (isRecord(parsed) && parsed.format === SNAPSHOT_FORMAT) {
    const snapshot = validateSnapshot(parsed);
    return { file: fileInfo, snapshot, envelope: null };
  }

  // نسخة محلية/سحابية مشفرة بصيغة envelope.
  const clean = passphrase ? normalizePassphrase(passphrase) : sessionPassphrase;
  if (!clean) throw new BackupError("no-key", "أدخل مفتاح الاستعادة لفك تشفير الملف.");
  if (!isCryptoAvailable()) throw new BackupError("not-secure", "التشفير يحتاج HTTPS أو localhost.");

  const { snapshot: raw, envelope } = await decryptEnvelope(text, clean);
  const snapshot = validateSnapshot(raw);

  if (
    envelope.createdAt !== snapshot.createdAt ||
    envelope.schemaVersion !== snapshot.schemaVersion ||
    envelope.shopName !== snapshot.shopName ||
    envelope.appVersion !== snapshot.appVersion
  ) {
    throw new BackupError("corrupt", "بيانات النسخة لا تطابق محتواها. تم رفضها.");
  }

  sessionPassphrase = clean;
  await refresh();
  return { file: fileInfo, snapshot, envelope };
}

async function applyValidatedRestore(verifiedSnapshotInput: BackupSnapshot): Promise<{ safetyDownloaded: boolean }> {
  const verifiedSnapshot = validateSnapshot(verifiedSnapshotInput);
  const safety = await createSnapshot();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let safetyDownloaded = false;

  // نسخة أمان إن أمكن: مشفرة إذا توفر المفتاح + Web Crypto، وإلا JSON غير مشفرة. لا تمنع الاستعادة.
  if (sessionPassphrase && isCryptoAvailable()) {
    try {
      const safetyEncrypted = await encryptSnapshot(safety, sessionPassphrase);
      downloadTextFile(safetyEncrypted.text, `cafe-safety-before-restore-${stamp}.json.enc`);
      safetyDownloaded = true;
    } catch {
      safetyDownloaded = false;
    }
  }
  if (!safetyDownloaded) {
    try {
      downloadTextFile(JSON.stringify(safety, null, 2), `cafe-safety-before-restore-${stamp}.json`);
      safetyDownloaded = true;
    } catch {
      safetyDownloaded = false;
    }
  }

  const preserved = await preservedMetaRows();
  await applySnapshot(verifiedSnapshot, preserved);   // معاملة Dexie واحدة ذرّية.

  await savePending({
    lastError: null,
    lastWarning: safetyDownloaded
      ? "تم إنشاء نسخة أمان من البيانات السابقة قبل الاستعادة."
      : "تمت الاستعادة، لكن المتصفح لم يسمح بتنزيل نسخة الأمان المحلية.",
    reauthRequired: false
  });

  clearSession();
  sessionPassphrase = null;
  return { safetyDownloaded };
}

export async function restoreFromCandidate(candidate: RestoreCandidate): Promise<RestoreResult> {
  // نسخة غير مشفرة: لا يلزم مفتاح. نسخة مشفرة: تم التحقق وتعيين المفتاح وقت التحضير.
  if (candidate.envelope && !sessionPassphrase) {
    return { ok: false, error: "أدخل مفتاح الاستعادة أولًا." };
  }

  setPhase("restoring");
  try {
    // تحقق أخير قبل أي كتابة.
    const verifiedSnapshot = validateSnapshot(candidate.snapshot);
    const { safetyDownloaded } = await applyValidatedRestore(verifiedSnapshot);
    setPhase("idle");
    await refresh();
    return { ok: true, safetyDownloaded };
  } catch (error) {
    setPhase("idle");
    await refresh();
    return { ok: false, error: errorText(error) };
  }
}
