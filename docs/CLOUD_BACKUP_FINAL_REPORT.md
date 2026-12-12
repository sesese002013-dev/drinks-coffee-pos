# Final Report — Google Drive Encrypted Cloud Backup & Restore (Café PWA v2.2)

> **Current rendered backup path (December 2026):** the active button is the home-only
> **«رفع البيانات على الدرايف»**, which exports a complete **unencrypted JSON Snapshot**
> (share or direct download) with no key, Web Crypto, HTTPS, Google, or OAuth token.
> Settings expose **«استعادة نسخة»**, which restores plain JSON directly without a password and
> asks for a key only when the selected file is actually encrypted. The Google Drive/passphrase
> UI described below remains implemented as optional code but is **not rendered** in the current app.

## 1. Executive summary

Implemented an optional, owner-controlled, encrypted cloud backup + restore layer on top of the
existing completed Café POS PWA. Architecture preserved; no restart; no existing feature removed.

**Final architecture:**

```
Android / browser PWA
  → local Dexie IndexedDB (ONLY operational source of truth, unchanged schema v5)
  → validated full-database snapshot (all 8 actual tables)
  → AES-GCM-256 encrypted JSON envelope (key derived with PBKDF2-SHA256, owner recovery key)
  → owner's Google Drive, visible folder "[Cafe Name] - Café App Backups"   (drive.file scope)
```

Google Drive is an external encrypted backup vault only. It is NOT an app server, database,
real-time sync, or a requirement for sales / inventory / invoices / reports / launch. Everything
works fully offline without Google.

---

## 2. Files created

### Backup module `src/features/backup/`
- `types.ts` — snapshot/envelope/state/config types, error type, reserved `appMeta` keys,
  `BACKUP_TABLES`, `BACKUP_FORMAT`, constants.
- `crypto.ts` — Web Crypto **AES-GCM 256**, **PBKDF2-SHA256 310,000** key derivation, random
  16-byte salt + 12-byte IV per backup, SHA-256 checksum, AES-GCM additional authenticated data,
  encrypted key verifier (not the key); `validateNewPassphrase`, `normalizePassphrase`.
- `snapshot.ts` — consistent read-only snapshot inside a Dexie read transaction; full validation;
  **atomic restore** `applySnapshot`: single Dexie `rw` transaction, clear + restore all tables,
  in-transaction verification, active-manager check; rollback on error. Reserved `appMeta` keys
  preserved (`cloud-backup-*`, `cloud-backup-device-id`, `cloud-backup-key-check`,
  `cloud-backup-config`, `cloud-backup-state`, `sync-state`, `sync-settings`); no Google secrets.
- `stateRepo.ts` — cloud config + backup state + key verifier + device id in `appMeta`;
  `markLocalChange()`; `ensureBackupState` (first run pending).
- `googleAuth.ts` — official **Google Identity Services** token client; scope
  `openid email profile https://www.googleapis.com/auth/drive.file`; no client secret; no Google
  password; in-memory short-lived access token; invalidation; `prompt: select_account`; cancellation
  / denied / expired / revoked / reauth / consent / popup errors; secure-context check; client id
  from `VITE_GOOGLE_CLIENT_ID`.
- `driveApi.ts` — Drive v3 REST + multipart upload; find-or-create visible folder using
  `appProperties.cafePosApp=drinks-coffee-pos` + `cafePosKind=backupFolder`; verify; list; download;
  delete; `appProperties.cafePosOperationKey` (+schema/version); `findFileByOperationKey`
  idempotency; `verifyUploadedFile` size + byte-for-byte remote content + metadata; `backupFileName`;
  `folderWebUrl`; `planRetention`. Folder name `${cafeName} - Café App Backups` (fallback `Café`).
- `engine.ts` — `initializeCloudBackup`, `subscribeCloudBackup`, `getCloudBackupSnapshot`,
  `setupOrUnlockPassphrase`, `unlockBackupPassphrase`, `lockBackupPassphrase`, `connectCloudBackup`,
  `disconnectCloudBackup`, `backupNow` (single-flight), `listCloudBackups`, `prepareRestore`,
  `restoreFromCandidate`, `exportLocalBackupFile`, `prepareLocalRestoreFile`.
  Auto scheduling: 90s debounce (`VITE_BACKUP_DEBOUNCE_MS`), retry 30/60/120/240/300s, triggers on
  local change / online / visibility→foreground / app start; requires idle + pending + connected +
  folder + recovery key + online; no promise after app close.
  Backup flow: snapshot → encrypt → folder → upload/idempotent → verify → success; pending cleared
  only if no newer local change during upload; failure keeps pending + error + reauth; retention
  cleanup after confirmed upload; retention failures only warn; folder renamed/deleted re-linked;
  folderName synced.
  Restore flow: verify auth → list → choose → recovery key → download → decrypt → full validate +
  envelope/snapshot match → explicit confirm → attempt encrypted safety copy of current data
  (`cafe-safety-before-restore-*.json.enc`) → preserved reserved meta → atomic replace → clear
  session → reload; mark pending; reject corrupted / incompatible / newer schema / wrong key /
  failed download. Disconnect stops timers + clears in-memory token + account connection; preserves
  local db + Drive files + recovery key; reconnect allowed.
- `download.ts`, `useCloudBackup.ts`.
- `CloudBackupCard.tsx` — Arabic RTL manager-only card in **إعدادات الكافيه**: status (connection,
  online, account, folder, last backup, pending count, last change, attempt, key, phase, error,
  warning); actions **ربط Google Drive / إعادة الربط / تحديث اتصال / نسخ الآن / استعادة نسخة / فصل
  Google Drive + confirmation**; recovery key setup (8+, confirm, loss acknowledgment; 12+
  recommended) / unlock / lock; notices; no secrets; no plaintext; offline; not-sync.
- `RestoreDialog.tsx` — list + date/size + choose + key + replacement warning + shop-name mismatch
  + summary (invoices, products, inventory, users, audit, settings counts, shop, version, schema,
  date) + safety note + explicit confirm; newest first; clear rejections.
- `LocalFileBackupCard.tsx` — **local encrypted + unencrypted JSON backup + restore** offline,
  no Google; encrypted download `.json.enc`; plain Snapshot download `.json`; auto-detect;
  same validation + atomic restore + safety + explicit confirm; wrong key / corrupted / incompatible
  rejected; data preserved on failure. Plain JSON download/restore requires no recovery key, HTTPS,
  Web Crypto, Google, or internet. Plain JSON contains all data unprotected.

### Wiring
- `src/main.tsx` — `initializeCloudBackup()` (non-fatal).
- `.env.example` — `VITE_GOOGLE_CLIENT_ID`, `VITE_BACKUP_DEBOUNCE_MS`; no secrets; `*.local`
  ignored; Client ID is public.
- `src/vite-env.d.ts` — env typings.
- `docs/GOOGLE_DRIVE_SETUP.md` — full Google Cloud + HTTPS + Android guide; placeholders only.
- `README.md` — cloud + local backup docs, retention, security, limits, tests, Google Cloud.
- `docs/CLOUD_BACKUP_FINAL_REPORT.md` — this report.

### Styles
- `src/styles.polish.css` — RTL cloud + local + restore; responsive incl. **320px**; restore
  full-screen on narrow; `.local-file-backup-card`. Verified no horizontal scroll at 320px.

### Tests (new `e2e/`)
- `phase-e-cloud-backup-check.mjs`
- `phase-e-local-file-backup-check.mjs`

---

## 3. Files modified (existing completed work preserved)

- `src/features/settings/StoreSettingsPage.tsx` — insert `CloudBackupCard`, `LocalFileBackupCard`;
  version label bound to `APP_VERSION`.
- `src/features/settings/storeSettingsRepo.ts` — `markLocalChange`.
- `src/features/catalog/catalogRepo.ts` — `markLocalChange` after inventory/drink/coffee
  add/edit/delete; seed marks pending when inserted; recipes route through `saveDrink`.
- `src/features/invoices/invoiceRepo.ts` — `markLocalChange` after successfully created invoice;
  `created` guard; idempotent repeated id no re-mark; atomic stock + invoice + counter + audit as
  before.
- `src/features/users/userRepo.ts` — `markLocalChange` after user add/edit/activate/deactivate/
  delete; seed marks pending when inserted; session changes NOT backed-up db changes.
- `src/features/backup/snapshot.ts` — `applySnapshot` appMeta verification fix; reserved filtering.
- `src/lib/version.ts` — `APP_VERSION = "2.2"`.
- `src/styles.polish.css`, `README.md`, `.env.example`, `docs/`, `src/vite-env.d.ts`,
  `src/main.tsx`.

**No business-logic changes** to sales, inventory deduction, invoice numbering, integer EGP money,
receipts, permissions, reports; Arabic RTL + EGP preserved; developer credit untouched; insecure
mode unaffected; existing local features intact.

---

## 4. Dexie schema & version — UNCHANGED

- `src/db/db.ts` **not modified**: `DB_SCHEMA_VERSION = 5`; Dexie `.version(1..5)` untouched;
  **no new tables**; **no migrations**; no index changes. No conflicts.
- `appMeta` reused; no Google keys stored in exported operational data; reserved key filtering +
  preservation on restore.

### Actual tables (all 8; complete snapshot)

1. `storeSettings` — cafe identity + invoice/receipt customization + phone + address + logo +
   footer + receipt message + currency (default EGP; changeable + persisted); id `store`.
2. `inventoryItems`.
3. `drinkProducts` (+recipes).
4. `coffeeWeightProducts`.
5. `invoices` (+lines/components +totals +number +createdBy +customer; stock reflected in inventory;
   `appMeta[invoice-counter]`).
6. `users` — manager/cashier; **`pinHash`, `pinSalt`, `pinAlgo`**, permissions, active, createdAt;
   always encrypted in backups.
7. `auditLog` (trims to 300 internally; backup includes current entries).
8. `appMeta` — `invoice-counter`, `catalog-seed`, backup keys...; reserved keys excluded; sync keys
   excluded; session (sessionStorage `pos-session-v1`) NOT in db.

### Cash drawer
- `CashDrawerCard` + `cashDrawerRepo`.
- Rendered channels: cash + aggregated transfers (Vodafone Cash, InstaPay, others).
- Recorded + actual + difference + match + notes per channel; totals.
- `cash-drawer-*` `appMeta`; audit; atomic confirmation; no schema.

### Customers + suppliers additions
- Customers + customer charges/payments + customer debt/balance stored in `appMeta`.
- Suppliers + supplier charges/payments + supplier debt/balance stored in `appMeta`.
- Manager-only invoice edit/delete with atomic stock + linked customer/supplier reversal + audit.

### Not present (nothing fabricated/exported; no schema change; would conflict if required)

Cash shifts; cash movements; separate supplier purchases; expenses;
refunds; returns; additional payment methods; tax; inventory ledger table. Customers page is
placeholder. Cash drawer regression = not broken; it wasn't present. Original blocked scope
confirmed absent.

---

## 5. OAuth (Google Cloud) — implementation + required user configuration

### Implementation
- Google Identity Services, browser **Token model**, official account chooser + consent; no custom
  password form; no client secret; no backend; no hardcoded developer account; nothing implies
  developer Drive.
- **Scope:** `https://www.googleapis.com/auth/drive.file` (least privilege; app-created files/
  folders; create + list + upload + download + delete app backups + folder; restore; retention;
  no broad Drive; no Gmail) + `openid`, `email`, `profile`.
- **Access token:** short-lived; memory only; expiry; invalidation on 401/revoke; not in IndexedDB
  / localStorage / sessionStorage / logs / snapshot. No refresh token in browser. Reauth on expired/
  revoked/denied/account-switch/new session. Cancellation. `navigator.onLine` not Drive check.
- **Honesty:** automated tests are mocked. Real Google authorization, real folder, real upload/
  download, expired/revoked against Google, Google verification NOT executed (no Google Cloud
  project / Client ID / HTTPS origin supplied).

### User-required Google Cloud setup (agent cannot perform; no secrets requested)

1. Create/select Google Cloud project (no Client Secret).
2. **Enable Google Drive API.**
3. **OAuth consent screen / Google Auth Platform:** app name; support + developer emails; audience
   **External** (personal) or **Internal**; **Testing** + **test users** (dev); scopes `drive.file`,
   `openid`, `email`, `profile`; publish + any Google **verification** for production per console.
4. **Create Web OAuth Client** (Web application).
   - **Authorized JavaScript origins** (no paths): `http://localhost:5174`, `http://127.0.0.1:5174`,
     `http://localhost:5173`, `http://127.0.0.1:5173`; add real ports; production/Android **HTTPS**
     origin; HTTPS tunnel. **No LAN HTTP** (`http://192.168.1.5:5174`); no `http://` non-localhost.
   - **Authorized redirect URIs:** not required for GIS token model; leave empty.
5. Public **`VITE_GOOGLE_CLIENT_ID`** in `.env.local` (dev) / build env (prod); restart Vite /
   rebuild; `VITE_*` baked at build. Copy `.env.example`. No Client Secret in repo/frontend.
6. Each café owner uses **own Google account**; no shared developer destination.

---

## 6. Encryption & recovery key

- **AES-GCM 256**; random IV + salt per backup; **PBKDF2-SHA256 310,000**; key derived in browser
  memory; session passphrase in JS memory only; never persisted plaintext; recovery key chosen by
  owner (8+; 12+ recommended); verifier-only `appMeta.cloud-backup-key-check`; verifier can't
  recover key; no plaintext snapshot leaves device; no plaintext Drive/local upload; `pinHash` /
  `pinSalt` always inside encrypted backups; secrets never logged.
- **Integrity:** SHA-256 checksum + AES-GCM tag + metadata AAD + `validateSnapshot` + envelope/
  snapshot match + in-transaction verification; corrupted rejected; no partial restore; previous
  data preserved.
- **Compatibility:** `drinks-coffee-pos-encrypted-backup` v1 + snapshot `drinks-coffee-pos-snapshot`
  v1 + appId `drinks-coffee-pos` + schemaVersion 5 + appVersion; reject unknown format / wrong app
  / incompatible / newer schema / missing data / invalid counts / duplicate usernames / no active
  manager; never silently mutate. Schema migration NOT added.
- **Losing recovery key = permanently unrecoverable**; no backdoor; no key recovery; rotation
  requires new backups under new key; keep key separate from Drive; test restore.
- Safety copy uses same key; safety-download failure doesn't block restore; not auto-uploaded.

---

## 7. Automatic backup

Every successful local write in settings/catalog/inventory/recipe/drink/coffee/invoice/user +
seeding marks pending; internal backup keys don't; `markLocalChange` can't fail original; first run
pending. Offline / failed / key-locked / disconnected / reauth changes remain pending across
restarts; retry on app start / foreground / online / manual / reconnect / key unlock. Concurrent
writes safe; no upload after close; no sync; no merge; backup failures never interrupt POS.

---

## 8. Retention

`planRetention`, default 7: keep newest successful + newest per calendar day, up to 7 distinct
days; list backups newest first + size + date; delete only older app backups after newer upload
confirmed; never delete only successful; cleanup error doesn't invalidate; no duplicate uploads
where practical (operation key + checksum; incomplete duplicate replaced); `pendingOperationId`
reused per pending operation; invoice id idempotency.

---

## 9. Restore

Sources: Google Drive list + local encrypted file + local unencrypted Snapshot JSON. Full replace; no merge. Warning + explicit
confirmation. Data preserved on failure. Session cleared; reload. Snapshot + envelope + checksum +
schema verified; reserved metadata preserved on-device (not read from backup); `hasPendingChanges`
set + pending operation for re-upload; `deviceId`, cloud config, folder, account, key verifier
preserved; Google token in-memory lost on reload → re-authorization; user session requires fresh
login from backed-up users; shop-name mismatch warning. Local file backup shares
`restoreFromCandidate`. Safety copy attempted. Clean-device restore documented.

---

## 10. Security limitations / known issues

- Google Drive + encrypted backups require **HTTPS or localhost** for OAuth + Web Crypto; cloud
  feature shows not-secure on insecure HTTP; app itself still runs offline. **Plain local JSON
  export/restore does not require HTTPS, Web Crypto, recovery key, Google, or internet.** Insecure
  PIN/id fallbacks already in app.
- No real Google test; no production OAuth audit; no verification by Google; no secrets committed.
- Browser PWA can't guarantee background upload after close; may need reauthorization; `drive.file`
  only sees app-created files; original folder inaccessible after account switch.
- Single-owner; no multi-device merge; concurrent device edits unresolved; restore replaces; audit
  log trimmed at 300.
- Build passes cleanly; no vitest unit tests in repo (`npm run test` reports no test files); only
  Playwright e2e; screenshots not used.

---

## 11. Tests executed & exact results

**Automated (no real Google):**

- `npm run build` (tsc + vite + PWA) → **PASS exit 0**
- `npx tsc --noEmit` → **PASS**
- `npm run test` (Vitest) → **No test files found** (project uses Playwright; no vitest suites;
  not a regression)
- Playwright Chromium `BASE_URL=http://127.0.0.1:5174`, `PLAYWRIGHT_CHANNEL=chrome`, **13/13 PASS**:
  1. `phase-a-ui-v2-check.mjs` PASS
  2. `phase-a-touch-scroll-check.mjs` PASS
  3. `phase-a-polish-check.mjs` PASS
  4. `phase-b-catalog-check.mjs` PASS
  5. `phase-c-checkout-check.mjs` PASS
  6. `phase-d-users-reports-check.mjs` PASS
  7. `phase-d-insecure-crypto-check.mjs` PASS
  8. `phase-e-cloud-backup-check.mjs` PASS — mocked GIS + Drive: encrypted; no plaintext
     (`invoices`,`pinHash`); AES-GCM/PBKDF2; salt+iv; wrong key; corrupted; first backup; folder
     created once; auto backup; retention one-per-day + latest; pending on auth/network failure;
     retry; reauth; reconnect; explicit replace; safety copy; atomic replace; session reset;
     incompatible rejected; disconnect keeps data + Drive; local sale after disconnect; 320px; no
     page/console errors (mocked 401/503 filtered).
  9. `phase-e-local-file-backup-check.mjs` PASS — local encrypted export; no plaintext; wrong key;
     corrupted; incompatible; data unchanged on failure; explicit confirm; atomic restore; safety;
     session reset; 320px.
  10. `phase-e-plain-local-backup-insecure-check.mjs` PASS — plain direct Snapshot JSON; all tables; no key; no Web Crypto; no HTTPS; no Google; offline; invalid/incompatible rejected; atomic full replace; schema unchanged.

**Regression:** schema v5 unchanged; no migrations; db.ts unmodified; all phases re-run PASS;
insecure test PASS; Arabic RTL + EGP; only `E:\AAA`; nothing claimed against real Google.

---

### Additional tests
- phase-e-customers-suppliers-check
- phase-e-invoice-edit-delete-check

- phase-e-pos-payments-check

## 12. Real Android test — USER performs personally (not claimed)

Prereqs: §5; `VITE_GOOGLE_CLIENT_ID`; HTTPS production deploy or HTTPS tunnel; matching Authorized
JavaScript Origin; Android Chrome; recovery key saved safely; clear site data.

1. Open PWA; verify secure; **Install**; login manager.
2. Settings → cloud backup; recovery key setup; Connect Google Drive; choose **own Gmail**; approve
   `drive.file` + account; test cancellation; reconnect + approve.
3. Verify account; open Google Drive; find visible **[Cafe Name] - Café App Backups**; verify first
   **encrypted** backup; no plaintext.
4. Create test sales; edit product + inventory + recipe + user + settings; verify pending + auto
   backup while app open + online (~90s); verify new encrypted backup.
5. **Disable internet;** sell + edit; verify sales/inventory/invoices/reports + pending work;
   verify no false cloud success; verify no POS block.
6. **Re-enable internet;** verify retry + upload + pending clears after confirm; reopen + foreground
   retry; re-auth if prompted; **Backup Now**.
7. **Restore** (same/clean): unlock key; list; pick backup; key; summary; read replacement warning;
   add test sale to verify replacement; confirm; accept safety download; verify login + invoices +
   stock + reports + users + settings; session reset.
8. **Local file backup:** download; disable internet; restore; verify.
9. **Disconnect;** verify local db + Drive files + no new uploads + normal offline/online;
   reconnect.

---

## 13. Setup docs & report locations

- `docs/GOOGLE_DRIVE_SETUP.md`
- `docs/CLOUD_BACKUP_FINAL_REPORT.md`
- `.env.example`
- `README.md`
- `.env.local` for real secrets config (git-ignored; contains public Client ID only — never Client
  Secret / recovery key / access token).

## 14. Agent completed vs. user manual

Agent: code + UI + wiring + encryption + snapshot/restore + Drive adapter + OAuth wiring +
retention + auto + local backup + docs + mocked E2E + build + regressions + cleanup.

User/manual: Google Cloud project + Drive API + OAuth consent + Client ID + verified HTTPS +
origins + real authorization + Google verification/publishing + real Drive checks + real Android
test + recovery-key custody.