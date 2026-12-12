import { isCryptoAvailable } from "./crypto";
import { BackupError } from "./types";

const CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "").trim();
const SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive.file"
].join(" ");
const GIS_SCRIPT = "https://accounts.google.com/gsi/client";

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
}

interface GoogleOauth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => TokenClient;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOauth2;
      };
    };
  }
}

export interface GoogleAccountInfo {
  email: string | null;
  name: string | null;
}

let accessToken: string | null = null;
let accessTokenExpiresAt = 0;
let gisPromise: Promise<GoogleOauth2> | null = null;

export function getGoogleClientId(): string {
  return CLIENT_ID;
}

export function isGoogleConfigured(): boolean {
  return /^\d+-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(CLIENT_ID);
}

export function isSecureEnvironment(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && isCryptoAvailable();
}

function loadGis(): Promise<GoogleOauth2> {
  const existing = window.google?.accounts?.oauth2;
  if (existing) return Promise.resolve(existing);
  if (gisPromise) return gisPromise;

  gisPromise = new Promise<GoogleOauth2>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SCRIPT;
    script.async = true;
    script.defer = true;
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new BackupError("auth", "تعذر تحميل خدمة تسجيل الدخول من Google. تحقق من الإنترنت ثم أعد المحاولة."));
    }, 20_000);

    script.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2) {
        reject(new BackupError("auth", "خدمة تسجيل الدخول من Google غير متاحة في هذا المتصفح."));
        return;
      }
      resolve(oauth2);
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      reject(new BackupError("auth", "تعذر تحميل خدمة تسجيل الدخول من Google. تحقق من الإنترنت."));
    };
    document.head.appendChild(script);
  }).catch((error) => {
    gisPromise = null;
    throw error;
  });

  return gisPromise;
}

export function getValidAccessToken(): string | null {
  if (!accessToken) return null;
  if (Date.now() >= accessTokenExpiresAt - 60_000) {
    invalidateAccessToken();
    return null;
  }
  return accessToken;
}

export function invalidateAccessToken(): void {
  accessToken = null;
  accessTokenExpiresAt = 0;
}

export function disconnectGoogleAuth(): void {
  invalidateAccessToken();
}

function authErrorMessage(error: { type?: string; message?: string } | undefined): string {
  const type = error?.type ?? "";
  if (type === "popup_closed" || type === "popup_closed_by_user") {
    return "تم إغلاق نافذة Google قبل إتمام الربط. لم يتم تغيير أي بيانات.";
  }
  if (type === "access_denied") {
    return "تم رفض إذن Google Drive. لن تعمل النسخ السحابي حتى تمنح الإذن.";
  }
  if (type === "interaction_required" || type === "consent_required") {
    return "يحتاج Google إلى إعادة تأكيد الإذن.";
  }
  return error?.message
    ? `تعذر ربط Google Drive: ${error.message}`
    : "تعذر ربط Google Drive. تحقق من إعداد OAuth والشبكة.";
}

export async function connectGoogle(): Promise<string> {
  if (!isGoogleConfigured()) {
    throw new BackupError(
      "not-configured",
      "لم يتم إعداد Google OAuth بعد. أضف VITE_GOOGLE_CLIENT_ID في ملف البيئة وأعد تشغيل/بناء التطبيق."
    );
  }
  if (!isSecureEnvironment()) {
    throw new BackupError(
      "not-secure",
      "الربط والتشفير يحتاجان HTTPS أو localhost. لا تستخدم عنوان IP محليًا عبر HTTP."
    );
  }
  const oauth2 = await loadGis();

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    let client: TokenClient;
    try {
      client = oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (response) => {
          if (response.error || !response.access_token) {
            finish(() => reject(new BackupError("auth", authErrorMessage({
              type: response.error,
              message: response.error_description
            }))));
            return;
          }
          const expiresIn = Number(response.expires_in ?? 3600);
          accessToken = response.access_token;
          accessTokenExpiresAt = Date.now() + (Number.isFinite(expiresIn) ? expiresIn : 3600) * 1000;
          finish(() => resolve(response.access_token!));
        },
        error_callback: (error) => {
          finish(() => reject(new BackupError("auth", authErrorMessage(error))));
        }
      });
    } catch (error) {
      reject(error instanceof BackupError ? error : new BackupError("auth", authErrorMessage(undefined)));
      return;
    }

    try {
      client.requestAccessToken({ prompt: "select_account" });
    } catch (error) {
      finish(() => reject(
        error instanceof BackupError
          ? error
          : new BackupError("auth", "تعذر فتح نافذة تسجيل الدخول من Google.")
      ));
    }
  });
}

export async function fetchGoogleAccountInfo(token: string): Promise<GoogleAccountInfo> {
  try {
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.status === 401) {
      invalidateAccessToken();
      throw new BackupError("reauth", "انتهت صلاحية اتصال Google. أعد الربط للمتابعة.");
    }
    if (!response.ok) return { email: null, name: null };
    const data = (await response.json()) as { email?: unknown; name?: unknown };
    return {
      email: typeof data.email === "string" ? data.email : null,
      name: typeof data.name === "string" ? data.name : null
    };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    return { email: null, name: null };
  }
}
