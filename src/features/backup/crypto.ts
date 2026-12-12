import {
  BACKUP_APP_ID,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BackupError,
  type BackupSnapshot,
  type EncryptedEnvelope
} from "./types";

const PBKDF2_ITERATIONS = 310_000;
const KEY_CHECK_AAD = "cafe-backup-key-check-v1";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function isCryptoAvailable(): boolean {
  return typeof crypto !== "undefined" && Boolean(crypto.subtle);
}

function assertCrypto(): void {
  if (!isCryptoAvailable()) {
    throw new BackupError(
      "not-secure",
      "تشفير النسخ يحتاج اتصالًا آمنًا (HTTPS أو localhost). شغّل التطبيق عبر HTTPS قبل استخدام النسخ السحابي."
    );
  }
}

export function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize("NFKC").trim();
}

export function validateNewPassphrase(passphrase: string): string {
  const clean = normalizePassphrase(passphrase);
  if (clean.length < 8) {
    throw new BackupError("no-key", "مفتاح الاستعادة يجب أن يكون 8 أحرف على الأقل.");
  }
  if (clean.length > 200) {
    throw new BackupError("no-key", "مفتاح الاستعادة أطول من الحد المسموح.");
  }
  return clean;
}

function randomBytes(length: number): Uint8Array {
  assertCrypto();
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    throw new BackupError("corrupt", "النسخة الاحتياطية تالفة: ترميز غير صالح.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  assertCrypto();
  return new Uint8Array(await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes)));
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await sha256Bytes(encoder.encode(text));
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  assertCrypto();
  const material = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(encoder.encode(normalizePassphrase(passphrase))),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256"
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function envelopeAad(envelope: EncryptedEnvelope): Uint8Array {
  return encoder.encode(JSON.stringify({
    format: envelope.format,
    formatVersion: envelope.formatVersion,
    appId: envelope.appId,
    appVersion: envelope.appVersion,
    schemaVersion: envelope.schemaVersion,
    createdAt: envelope.createdAt,
    shopName: envelope.shopName,
    checksum: envelope.checksum
  }));
}

export async function encryptSnapshot(
  snapshot: BackupSnapshot,
  passphrase: string
): Promise<{ text: string; envelope: EncryptedEnvelope }> {
  validateNewPassphrase(passphrase);
  const plaintext = JSON.stringify(snapshot);
  const checksum = await sha256Hex(plaintext);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);

  const metadata: EncryptedEnvelope = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    appId: BACKUP_APP_ID,
    appVersion: snapshot.appVersion,
    schemaVersion: snapshot.schemaVersion,
    createdAt: snapshot.createdAt,
    shopName: snapshot.shopName,
    checksum,
    encryption: {
      algorithm: "AES-GCM",
      kdf: "PBKDF2",
      hash: "SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv)
    },
    payload: ""
  };

  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(envelopeAad(metadata)),
      tagLength: 128
    },
    key,
    toArrayBuffer(encoder.encode(plaintext))
  );
  metadata.payload = bytesToBase64(new Uint8Array(ciphertext));
  return { text: JSON.stringify(metadata), envelope: metadata };
}

function parseEnvelope(text: string): EncryptedEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError("corrupt", "النسخة الاحتياطية ليست ملفًا صالحًا.");
  }
  const value = parsed as Partial<EncryptedEnvelope>;
  if (
    !value ||
    value.format !== BACKUP_FORMAT ||
    value.formatVersion !== BACKUP_FORMAT_VERSION ||
    value.appId !== BACKUP_APP_ID ||
    typeof value.payload !== "string" ||
    typeof value.checksum !== "string" ||
    typeof value.createdAt !== "number" ||
    !value.encryption ||
    value.encryption.algorithm !== "AES-GCM" ||
    value.encryption.kdf !== "PBKDF2" ||
    value.encryption.hash !== "SHA-256" ||
    !Number.isSafeInteger(value.encryption.iterations) ||
    value.encryption.iterations < 100_000 ||
    value.encryption.iterations > 2_000_000 ||
    typeof value.encryption.salt !== "string" ||
    typeof value.encryption.iv !== "string"
  ) {
    throw new BackupError("corrupt", "صيغة النسخة الاحتياطية غير معروفة أو تالفة.");
  }
  return value as EncryptedEnvelope;
}

export async function decryptEnvelope(
  text: string,
  passphrase: string
): Promise<{ snapshot: unknown; envelope: EncryptedEnvelope }> {
  assertCrypto();
  const envelope = parseEnvelope(text);
  const salt = base64ToBytes(envelope.encryption.salt);
  const iv = base64ToBytes(envelope.encryption.iv);
  const payload = base64ToBytes(envelope.payload);
  if (salt.length !== 16 || iv.length !== 12 || payload.length === 0) {
    throw new BackupError("corrupt", "بيانات تشفير النسخة غير مكتملة.");
  }

  const key = await deriveKey(passphrase, salt, envelope.encryption.iterations);
  let plaintextBytes: Uint8Array;
  try {
    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(envelopeAad(envelope)),
        tagLength: 128
      },
      key,
      toArrayBuffer(payload)
    );
    plaintextBytes = new Uint8Array(decrypted);
  } catch {
    throw new BackupError(
      "bad-key",
      "مفتاح الاستعادة غير صحيح، أو النسخة الاحتياطية تالفة. لم يتم تغيير أي بيانات."
    );
  }

  const plaintext = decoder.decode(plaintextBytes);
  const checksum = await sha256Hex(plaintext);
  if (checksum !== envelope.checksum) {
    throw new BackupError("corrupt", "فشل التحقق من سلامة النسخة الاحتياطية. لم يتم تغيير أي بيانات.");
  }

  let snapshot: unknown;
  try {
    snapshot = JSON.parse(plaintext);
  } catch {
    throw new BackupError("corrupt", "محتوى النسخة الاحتياطية تالف.");
  }
  return { snapshot, envelope };
}

export async function createKeyVerifier(passphrase: string): Promise<string> {
  validateNewPassphrase(passphrase);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(encoder.encode(KEY_CHECK_AAD)),
      tagLength: 128
    },
    key,
    toArrayBuffer(encoder.encode(KEY_CHECK_AAD))
  );
  return JSON.stringify({
    v: 1,
    algorithm: "AES-GCM",
    kdf: "PBKDF2",
    hash: "SHA-256",
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    payload: bytesToBase64(new Uint8Array(ciphertext))
  });
}

export async function verifyKeyVerifier(verifierText: string, passphrase: string): Promise<boolean> {
  assertCrypto();
  let value: {
    v?: number;
    iterations?: number;
    salt?: string;
    iv?: string;
    payload?: string;
  };
  try {
    value = JSON.parse(verifierText);
  } catch {
    return false;
  }
  if (
    value.v !== 1 ||
    !Number.isSafeInteger(value.iterations) ||
    (value.iterations ?? 0) < 100_000 ||
    typeof value.salt !== "string" ||
    typeof value.iv !== "string" ||
    typeof value.payload !== "string"
  ) {
    return false;
  }
  try {
    const key = await deriveKey(passphrase, base64ToBytes(value.salt), value.iterations!);
    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(base64ToBytes(value.iv)),
        additionalData: toArrayBuffer(encoder.encode(KEY_CHECK_AAD)),
        tagLength: 128
      },
      key,
      toArrayBuffer(base64ToBytes(value.payload))
    );
    return decoder.decode(decrypted) === KEY_CHECK_AAD;
  } catch {
    return false;
  }
}
