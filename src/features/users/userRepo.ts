import { db } from "../../db/db";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { requireDeletePermission } from "./deleteAuthorization";
import {
  DEFAULT_CASHIER_PERMISSIONS,
  DEFAULT_LOGINS,
  ROLE_LABELS,
  permissionsForUser,
  type PermissionKey,
  type SessionUser,
  type User,
  type UserRole
} from "./types";

import { randomHex, randomId } from "../../lib/id";
import type { PinAlgorithm } from "./types";

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 60000;
const SHA256_ROUNDS = 1000;
const SESSION_KEY = "pos-session-v1";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const schedule = new Uint32Array(64);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = schedule[index - 15];
      const w2 = schedule[index - 2];
      const s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3);
      const s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10);
      schedule[index] = (schedule[index - 16] + s0 + schedule[index - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let index = 0; index < 64; index += 1) {
      const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[index] + schedule[index]) >>> 0;
      const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((word, index) => digestView.setUint32(index * 4, word));
  return digest;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hashPinSha256(pin: string, salt: string): string {
  let current = toHex(sha256Bytes(encoder.encode(`${salt}:${pin}`)));
  for (let round = 0; round < SHA256_ROUNDS; round += 1) {
    current = toHex(sha256Bytes(encoder.encode(`${current}:${round}`)));
  }
  return current;
}

function currentPinAlgorithm(): PinAlgorithm {
  return typeof crypto !== "undefined" && crypto.subtle ? "pbkdf2" : "sha256";
}

export async function hashPin(
  pin: string,
  salt: string,
  algorithm: PinAlgorithm = "pbkdf2"
): Promise<string> {
  if (algorithm === "sha256") return hashPinSha256(pin, salt);
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("هذا الاتصال لا يدعم التحقق الآمن. افتح التطبيق من localhost أو عبر HTTPS.");
  }

  const key = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: encoder.encode(salt), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return toHex(new Uint8Array(bits));
}

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

function cleanName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function validatePin(pin: string): void {
  if (!/^\d{4,8}$/.test(pin)) {
    throw new Error("الرمز يجب أن يكون من 4 إلى 8 أرقام");
  }
}

async function makeUser(input: {
  name: string;
  username: string;
  role: UserRole;
  pin: string;
  permissions?: PermissionKey[];
  active?: boolean;
}): Promise<User> {
  const name = cleanName(input.name);
  const username = normalizeUsername(input.username);
  if (!name) throw new Error("اسم المستخدم الكامل مطلوب");
  if (!/^[a-z0-9._-]{3,24}$/.test(username)) {
    throw new Error("اسم الدخول من 3 إلى 24 حرفًا إنجليزيًا أو رقمًا أو . _ - بدون مسافات");
  }
  validatePin(input.pin);

  const pinSalt = randomHex(16);
  const pinAlgo = currentPinAlgorithm();
  return {
    id: randomId(),
    name,
    username,
    role: input.role,
    pinSalt,
    pinHash: await hashPin(input.pin, pinSalt, pinAlgo),
    pinAlgo,
    permissions: input.role === "manager"
      ? []
      : (input.permissions ?? [...DEFAULT_CASHIER_PERMISSIONS]),
    active: input.active ?? true,
    createdAt: Date.now()
  };
}

let seedPromise: Promise<void> | null = null;

export function ensureUsersSeeded(): Promise<void> {
  seedPromise ??= seedUsersOnce();
  return seedPromise;
}

async function seedUsersOnce(): Promise<void> {
  if ((await db.users.count()) > 0) return;

  const [manager, cashier] = await Promise.all([
    makeUser({
      name: "المدير",
      username: DEFAULT_LOGINS[0].username,
      role: "manager",
      pin: DEFAULT_LOGINS[0].pin
    }),
    makeUser({
      name: "الكاشير",
      username: DEFAULT_LOGINS[1].username,
      role: "cashier",
      pin: DEFAULT_LOGINS[1].pin,
      permissions: ["invoices"]
    })
  ]);

  // معاملة واحدة تمنع الزرع المزدوج عند تشغيل React StrictMode مرتين.
  const seeded = await db.transaction("rw", db.users, async () => {
    if ((await db.users.count()) === 0) {
      await db.users.bulkPut([manager, cashier]);
      return true;
    }
    return false;
  });
  if (seeded) await markLocalChange();
}

export async function loadUsers(): Promise<User[]> {
  const users = await db.users.toArray();
  return users.sort((a, b) => {
    if (a.role !== b.role) return a.role === "manager" ? -1 : 1;
    return a.name.localeCompare(b.name, "ar");
  });
}

export async function authenticate(username: string, pin: string): Promise<SessionUser> {
  const user = await db.users.where("username").equals(normalizeUsername(username)).first();
  if (!user || !user.active) throw new Error("اسم الدخول غير موجود أو الحساب معطّل");

  const candidate = await hashPin(pin, user.pinSalt, user.pinAlgo ?? "pbkdf2");
  if (candidate !== user.pinHash) throw new Error("الرمز غير صحيح");

  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    permissions: permissionsForUser(user)
  };
}

export async function createUser(input: {
  name: string;
  username: string;
  role: UserRole;
  pin: string;
  permissions?: PermissionKey[];
}): Promise<User> {
  const username = normalizeUsername(input.username);
  const existing = await db.users.where("username").equals(username).first();
  if (existing) throw new Error("اسم الدخول مستخدم بالفعل");

  const user = await makeUser(input);
  await db.users.put(user);
  await logAudit("user", `أضاف مستخدم «${user.name}» بصلاحية ${ROLE_LABELS[user.role]}`);
  await markLocalChange();
  return user;
}

export async function updateUser(
  id: string,
  input: { name: string; username: string; role: UserRole; pin?: string; permissions?: PermissionKey[] }
): Promise<User> {
  const current = await db.users.get(id);
  if (!current) throw new Error("المستخدم غير موجود");

  const name = cleanName(input.name);
  const username = normalizeUsername(input.username);
  if (!name) throw new Error("اسم المستخدم الكامل مطلوب");
  if (!/^[a-z0-9._-]{3,24}$/.test(username)) {
    throw new Error("اسم الدخول من 3 إلى 24 حرفًا إنجليزيًا أو رقمًا أو . _ - بدون مسافات");
  }

  if (input.role !== current.role) {
    await assertNotLastManager(current, "تغيير صلاحية آخر مدير");
  }

  const duplicate = await db.users.where("username").equals(username).first();
  if (duplicate && duplicate.id !== id) throw new Error("اسم الدخول مستخدم بالفعل");

  const next: User = {
    ...current,
    name,
    username,
    role: input.role,
    permissions: input.role === "manager"
      ? []
      : (input.permissions ?? permissionsForUser(current))
  };
  if (input.pin) {
    validatePin(input.pin);
    const pinAlgo = currentPinAlgorithm();
    next.pinSalt = randomHex(16);
    next.pinHash = await hashPin(input.pin, next.pinSalt, pinAlgo);
    next.pinAlgo = pinAlgo;
  }

  await db.users.put(next);
  await logAudit("user", `عدّل مستخدم «${next.name}» (${ROLE_LABELS[next.role]})`);
  await markLocalChange();
  return next;
}

async function assertNotLastManager(user: User, action: string): Promise<void> {
  if (user.role !== "manager" || !user.active) return;
  const activeManagers = await db.users.filter((row) => row.role === "manager" && row.active).count();
  if (activeManagers <= 1) {
    throw new Error(`لا يمكن ${action}: يجب أن يبقى مدير نشط واحد على الأقل`);
  }
}

export async function setUserActive(id: string, active: boolean): Promise<User> {
  const user = await db.users.get(id);
  if (!user) throw new Error("المستخدم غير موجود");
  if (!active) await assertNotLastManager(user, "تعطيل آخر مدير");

  const next = { ...user, active };
  await db.users.put(next);
  await logAudit("user", `${active ? "فعّل" : "عطّل"} حساب «${next.name}»`);
  await markLocalChange();
  return next;
}

export async function deleteUser(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف مستخدم");
  const user = await db.users.get(id);
  if (!user) throw new Error("المستخدم غير موجود");
  await assertNotLastManager(user, "حذف آخر مدير");
  await db.users.delete(id);
  await logAudit("user", `حذف مستخدم «${user.name}»`);
  await markLocalChange();
}

export function saveSession(user: SessionUser): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: user.id }));
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

export async function restoreSession(): Promise<SessionUser | null> {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as { id?: string };
    if (!parsed.id) return null;
    const user = await db.users.get(parsed.id);
    if (!user || !user.active) return null;
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      permissions: permissionsForUser(user)
    };
  } catch {
    return null;
  }
}
