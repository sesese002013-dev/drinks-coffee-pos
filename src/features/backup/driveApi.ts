import { getValidAccessToken, invalidateAccessToken } from "./googleAuth";
import {
  BACKUP_APP_ID,
  BACKUP_FILE_KIND,
  BACKUP_FOLDER_KIND,
  BackupError,
  type BackupFileInfo
} from "./types";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const APP_FILTER = `appProperties has { key='cafePosApp' and value='${BACKUP_APP_ID}' }`;

interface DriveFile {
  id?: string;
  name?: string;
  size?: string;
  createdTime?: string;
  mimeType?: string;
  trashed?: boolean;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function appPropertyFilter(key: string, value: string): string {
  return `appProperties has { key='${escapeQueryValue(key)}' and value='${escapeQueryValue(value)}' }`;
}

function parseGoogleError(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; errors?: { reason?: string }[] } };
    return parsed.error?.errors?.[0]?.reason || parsed.error?.message || "";
  } catch {
    return "";
  }
}

async function driveFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getValidAccessToken();
  if (!token) {
    throw new BackupError("reauth", "انتهت صلاحية اتصال Google أو لم يتم الربط. أعد الربط للمتابعة.");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new BackupError("network", "انتهت مهلة الاتصال بـ Google Drive. ستبقى النسخة معلقة.");
    }
    throw new BackupError("network", "تعذر الوصول إلى Google Drive. تحقق من الإنترنت.");
  }

  if (response.status === 401) {
    invalidateAccessToken();
    throw new BackupError("reauth", "انتهت صلاحية اتصال Google. أعد الربط للمتابعة.");
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const reason = parseGoogleError(body);
    if (response.status === 403 && reason === "rateLimitExceeded") {
      throw new BackupError("network", "Google Drive يرفض الطلبات مؤقتًا. ستتم المحاولة لاحقًا.");
    }
    if (response.status === 403) {
      throw new BackupError("auth", "إذن Google Drive غير كافٍ. أعد الربط وامنح إذن الملفات.");
    }
    if (response.status === 404) {
      throw new BackupError("no-folder", "ملف أو مجلد Google Drive غير موجود. سيُعاد إنشاء المجلد عند الحاجة.");
    }
    if (response.status === 429 || response.status >= 500) {
      throw new BackupError("network", "Google Drive غير متاح مؤقتًا. ستبقى النسخة معلقة وتُعاد المحاولة.");
    }
    throw new BackupError("network", `رفض Google Drive الطلب (${response.status}).`);
  }
  return response;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await driveFetch(url, init);
  return response.json() as Promise<T>;
}

function toFileInfo(file: DriveFile): BackupFileInfo | null {
  if (!file.id || !file.name) return null;
  return {
    id: file.id,
    name: file.name,
    size: Number(file.size ?? 0),
    createdTime: file.createdTime ?? new Date(0).toISOString(),
    webViewLink: file.webViewLink
  };
}

export async function verifyBackupFolder(folderId: string): Promise<BackupFileInfo | null> {
  try {
    const file = await requestJson<DriveFile>(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed,createdTime,webViewLink`
    );
    if (!file.id || file.trashed || file.mimeType !== FOLDER_MIME) return null;
    return {
      id: file.id,
      name: file.name ?? "مجلد النسخ",
      size: 0,
      createdTime: file.createdTime ?? new Date(0).toISOString(),
      webViewLink: file.webViewLink
    };
  } catch (error) {
    if (error instanceof BackupError && error.code === "no-folder") return null;
    throw error;
  }
}

async function findBackupFolder(): Promise<BackupFileInfo | null> {
  const params = new URLSearchParams({
    q: `${APP_FILTER} and ${appPropertyFilter("cafePosKind", BACKUP_FOLDER_KIND)} and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: "files(id,name,createdTime,webViewLink)",
    spaces: "drive",
    pageSize: "10",
    orderBy: "createdTime"
  });
  const data = await requestJson<{ files?: DriveFile[] }>(`${DRIVE_API}/files?${params.toString()}`);
  for (const file of data.files ?? []) {
    const info = toFileInfo(file);
    if (info) return { ...info, size: 0 };
  }
  return null;
}

export async function ensureBackupFolder(
  storedFolderId: string | null,
  shopName: string
): Promise<BackupFileInfo> {
  if (storedFolderId) {
    const existing = await verifyBackupFolder(storedFolderId);
    if (existing) return existing;
  }

  const reusable = await findBackupFolder();
  if (reusable) return reusable;

  const name = `${shopName.trim() || "Café"} - Café App Backups`;
  const created = await requestJson<DriveFile>(
    `${DRIVE_API}/files?fields=id,name,createdTime,webViewLink`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
        appProperties: {
          cafePosApp: BACKUP_APP_ID,
          cafePosKind: BACKUP_FOLDER_KIND
        }
      })
    }
  );
  if (!created.id) throw new BackupError("no-folder", "تعذر إنشاء مجلد النسخ في Google Drive.");
  return {
    id: created.id,
    name: created.name ?? name,
    size: 0,
    createdTime: created.createdTime ?? new Date().toISOString(),
    webViewLink: created.webViewLink
  };
}

export function backupFileName(createdAt: number): string {
  const date = new Date(createdAt);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `cafe-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.json.enc`;
}

interface UploadInput {
  folderId: string;
  fileName: string;
  encryptedText: string;
  operationKey: string;
  schemaVersion: number;
  appVersion: string;
  signal: AbortSignal;
}

export async function uploadBackup(input: UploadInput): Promise<BackupFileInfo> {
  const boundary = `cafe-backup-${crypto.randomUUID()}`;
  const metadata = {
    name: input.fileName,
    mimeType: "application/octet-stream",
    parents: [input.folderId],
    appProperties: {
      cafePosApp: BACKUP_APP_ID,
      cafePosKind: BACKUP_FILE_KIND,
      cafePosOperationKey: input.operationKey,
      cafePosSchema: String(input.schemaVersion),
      cafePosVersion: input.appVersion
    }
  };

  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    input.encryptedText,
    `\r\n--${boundary}--\r\n`
  ], { type: `multipart/related; boundary=${boundary}` });

  const params = new URLSearchParams({
    uploadType: "multipart",
    fields: "id,name,size,createdTime,webViewLink"
  });
  const created = await requestJson<DriveFile>(
    `${DRIVE_UPLOAD}/files?${params.toString()}`,
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
      signal: input.signal
    }
  );
  if (!created.id) throw new BackupError("network", "لم يؤكد Google Drive إنشاء ملف النسخة.");
  return {
    id: created.id,
    name: created.name ?? input.fileName,
    size: Number(created.size ?? 0),
    createdTime: created.createdTime ?? new Date().toISOString(),
    webViewLink: created.webViewLink
  };
}

export async function findFileByOperationKey(
  folderId: string,
  operationKey: string
): Promise<BackupFileInfo | null> {
  const params = new URLSearchParams({
    q: `${APP_FILTER} and '${escapeQueryValue(folderId)}' in parents and trashed = false and ${appPropertyFilter("cafePosOperationKey", operationKey)}`,
    fields: "files(id,name,size,createdTime,webViewLink)",
    spaces: "drive",
    pageSize: "5"
  });
  const data = await requestJson<{ files?: DriveFile[] }>(`${DRIVE_API}/files?${params.toString()}`);
  for (const file of data.files ?? []) {
    const info = toFileInfo(file);
    if (info) return info;
  }
  return null;
}

export async function verifyUploadedFile(
  fileId: string,
  minimumBytes: number,
  expectedContent?: string
): Promise<BackupFileInfo> {
  const file = await requestJson<DriveFile>(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,size,createdTime,webViewLink`
  );
  const info = toFileInfo(file);
  if (!info) throw new BackupError("network", "تعذر التحقق من ملف النسخة بعد الرفع.");
  if (!Number.isFinite(info.size) || info.size <= 0 || info.size < minimumBytes) {
    throw new BackupError("network", "ملف النسخة المرفوع غير مكتمل. ستبقى النسخة معلقة.");
  }
  if (expectedContent !== undefined) {
    // تحقق كامل: ما هو مخزّن في Drive يطابق ما رُفع حرفيًا ولم يُقصر على الحجم.
    const remote = await downloadBackupText(fileId);
    if (remote !== expectedContent) {
      throw new BackupError("network", "محتوى النسخة على Drive لا يطابق ما تم رفعه. ستبقى النسخة معلقة.");
    }
  }
  return info;
}

export async function listBackupFiles(folderId: string): Promise<BackupFileInfo[]> {
  const params = new URLSearchParams({
    q: `${APP_FILTER} and '${escapeQueryValue(folderId)}' in parents and trashed = false and ${appPropertyFilter("cafePosKind", BACKUP_FILE_KIND)}`,
    fields: "files(id,name,size,createdTime,webViewLink)",
    spaces: "drive",
    pageSize: "100",
    orderBy: "createdTime desc"
  });
  const data = await requestJson<{ files?: DriveFile[] }>(`${DRIVE_API}/files?${params.toString()}`);
  return (data.files ?? [])
    .map(toFileInfo)
    .filter((file): file is BackupFileInfo => Boolean(file))
    .sort((a, b) => Date.parse(b.createdTime) - Date.parse(a.createdTime));
}

export async function downloadBackupText(fileId: string): Promise<string> {
  const response = await driveFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`
  );
  return response.text();
}

export async function deleteBackupFile(fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { method: "DELETE" });
}

export function folderWebUrl(folderId: string | null): string | null {
  return folderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}` : null;
}

export interface RetentionPlan {
  keepIds: string[];
  deleteIds: string[];
}

// يحتفظ بأحدث نسخة ناجحة، ثم بأحدث نسخة من كل يوم لآخر 7 أيام مختلفة.
export function planRetention(files: BackupFileInfo[], dailyDays = 7): RetentionPlan {
  const sorted = [...files].sort((a, b) => Date.parse(b.createdTime) - Date.parse(a.createdTime));
  if (sorted.length === 0) return { keepIds: [], deleteIds: [] };

  const keepIds = new Set<string>([sorted[0].id]);
  const days = new Set<string>();
  const localDay = (file: BackupFileInfo) => {
    const date = new Date(file.createdTime);
    if (Number.isNaN(date.getTime())) return file.id;
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  };
  days.add(localDay(sorted[0]));

  for (const file of sorted) {
    if (days.size >= dailyDays) break;
    const day = localDay(file);
    if (days.has(day)) continue;
    days.add(day);
    keepIds.add(file.id);
  }

  return {
    keepIds: [...keepIds],
    deleteIds: sorted.filter((file) => !keepIds.has(file.id)).map((file) => file.id)
  };
}
