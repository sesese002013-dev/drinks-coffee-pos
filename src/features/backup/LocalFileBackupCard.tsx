import { useState } from "react";
import { prepareLocalRestoreFile, restoreFromCandidate } from "./engine";
import { BackupError, backupErrorMessage, type RestoreCandidate } from "./types";
import { useCloudBackup } from "./useCloudBackup";

const dateFormatter = new Intl.DateTimeFormat("ar-u-nu-latn", { dateStyle: "medium", timeStyle: "short" });

function formatDate(value: number | string): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? "تاريخ غير معروف" : dateFormatter.format(date);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function metaArrayCount(snapshot: RestoreCandidate["snapshot"], key: string): number {
  const row = snapshot.data.appMeta.find((entry) => isRecord(entry) && entry.id === key);
  if (!isRecord(row) || typeof row.value !== "string") return 0;
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function LocalRestoreDialog({ onClose }: { onClose: () => void }) {
  const cloud = useCloudBackup();
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [candidate, setCandidate] = useState<RestoreCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function handlePrepare() {
    if (!file || busy) return;
    setBusy(true); setError("");
    try {
      const prepared = await prepareLocalRestoreFile(file, passphrase.trim() || undefined);
      setCandidate(prepared); setPassphrase(""); setNeedsPassphrase(false);
    } catch (caught) {
      setCandidate(null);
      if (caught instanceof BackupError && caught.code === "no-key") {
        setNeedsPassphrase(true);
        setError("هذا الملف مشفر. أدخل مفتاح الاستعادة ثم أعد الفحص.");
      } else {
        setError(backupErrorMessage(caught));
      }
    } finally { setBusy(false); }
  }

  async function handleRestore() {
    if (!candidate || busy) return;
    setBusy(true); setError("");
    try {
      const result = await restoreFromCandidate(candidate);
      if (!result.ok) { setError(result.error ?? "تعذرت الاستعادة."); return; }
      setDone(true); window.setTimeout(() => window.location.reload(), 1800);
    } catch (caught) { setError(backupErrorMessage(caught)); } finally { setBusy(false); }
  }

  const customersCount = candidate ? metaArrayCount(candidate.snapshot, "customers-ledger-customers") : 0;
  const customerTransactionsCount = candidate ? metaArrayCount(candidate.snapshot, "customers-ledger-transactions") : 0;
  const suppliersCount = candidate ? metaArrayCount(candidate.snapshot, "suppliers-ledger-suppliers") : 0;
  const drawerCount = candidate ? metaArrayCount(candidate.snapshot, "cash-drawer-simple-receipts") + metaArrayCount(candidate.snapshot, "cash-drawer-receipts") : 0;

  return (
    <div className="restore-overlay" role="presentation">
      <section className="restore-dialog" role="dialog" aria-modal="true" aria-labelledby="local-restore-title">
        <div className="restore-heading">
          <div>
            <span className="restore-chip">استعادة مباشرة</span>
            <h3 id="local-restore-title">استعادة نسخة</h3>
            <p>اختر ملف JSON. لن تُكتب أي بيانات قبل فحص الملف وتأكيد الاستبدال.</p>
          </div>
          <button type="button" className="restore-close" onClick={onClose} disabled={busy || done} aria-label="إغلاق نافذة الاستعادة">×</button>
        </div>

        {done ? (
          <div className="restore-success" role="status"><strong>تمت الاستعادة بنجاح.</strong><p>سيُعاد تحميل التطبيق الآن.</p></div>
        ) : (
          <>
            {error && <p className="form-error" role="alert">{error}</p>}
            {!candidate ? (
              <div className="restore-prepare">
                <label>ملف النسخة<input type="file" accept=".json,.enc,.json.enc,application/json,application/octet-stream" onChange={(event)=>{setFile(event.target.files?.[0] ?? null); setCandidate(null); setError(""); setPassphrase(""); setNeedsPassphrase(false);}} disabled={busy} /></label>
                {needsPassphrase && (
                  <label>مفتاح الاستعادة<input type="password" value={passphrase} onChange={(event)=>setPassphrase(event.target.value)} autoComplete="current-password" disabled={busy || cloud.keyStatus === "unlocked"} placeholder="مطلوب لهذا الملف المشفر فقط" autoFocus /></label>
                )}
                <button type="button" className="primary-button" onClick={()=>void handlePrepare()} disabled={!file || busy}>{busy ? "جارٍ فحص الملف..." : needsPassphrase ? "فحص الملف وفك التشفير" : "فحص الملف"}</button>
                <small className="field-help">{needsPassphrase ? "أدخل المفتاح نفسه المستخدم عند إنشاء النسخة المشفرة." : "ملف JSON غير المشفر يُستعاد مباشرة دون مفتاح أو إنترنت. الملف المشفر يطلب المفتاح بعد الفحص فقط."}</small>
              </div>
            ) : (
              <div className="restore-preview">
                <h4>ملخص النسخة بعد فحصها</h4>
                <dl>
                  <div><dt>التاريخ</dt><dd>{formatDate(candidate.snapshot.createdAt)}</dd></div>
                  <div><dt>اسم الكافيه</dt><dd>{candidate.snapshot.shopName}</dd></div>
                  <div><dt>نوع النسخة</dt><dd>{candidate.envelope ? "مشفرة — تم فك التشفير" : "غير مشفرة — بدون مفتاح"}</dd></div>
                  <div><dt>الفواتير</dt><dd>{candidate.snapshot.counts.invoices}</dd></div>
                  <div><dt>المنتجات</dt><dd>{candidate.snapshot.counts.drinkProducts + candidate.snapshot.counts.coffeeWeightProducts}</dd></div>
                  <div><dt>الخامات</dt><dd>{candidate.snapshot.counts.inventoryItems}</dd></div>
                  <div><dt>العملاء</dt><dd>{customersCount}</dd></div>
                  <div><dt>حركات العملاء</dt><dd>{customerTransactionsCount}</dd></div>
                  <div><dt>الموردون</dt><dd>{suppliersCount}</dd></div>
                  <div><dt>سجلات الدرج</dt><dd>{drawerCount}</dd></div>
                  <div><dt>المستخدمون</dt><dd>{candidate.snapshot.counts.users}</dd></div>
                </dl>
                <div className="restore-danger" role="alert"><strong>تحذير: الاستعادة تستبدل كل بيانات هذا الجهاز.</strong><p>ستُحذف البيانات الحالية وتُستبدل ببيانات النسخة كاملة: المنتجات والوصفات والفواتير والعملاء والذمم والموردين والدرج والإعدادات. لا توجد مزامنة أو دمج.</p></div>
                <p className="restore-safety-note">سيُحاول التطبيق تنزيل نسخة أمان من البيانات الحالية قبل الاستبدال.</p>
                <div className="restore-actions"><button type="button" className="primary-button restore-confirm" onClick={()=>void handleRestore()} disabled={busy}>{busy ? "جارٍ الاستعادة..." : "استعادة واستبدال البيانات"}</button><button type="button" className="secondary-button" onClick={()=>{setCandidate(null); setError("");}} disabled={busy}>اختيار ملف آخر</button></div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default function LocalFileBackupCard() {
  const cloud = useCloudBackup();
  const [restoreOpen, setRestoreOpen] = useState(false);
  return (
    <>
      <section className="local-file-backup-card restore-local-backup-card" aria-labelledby="restore-local-backup-title">
        <div className="cloud-backup-heading"><div><span className="backup-badge">للمدير فقط</span><h3 id="restore-local-backup-title">استعادة نسخة</h3><p>استعادة كاملة من Snapshot JSON غير مشفرة أو مشفرة محليًا. النسخة غير المشفرة تُستعاد مباشرة دون مفتاح أو Google أو إنترنت.</p></div></div>
        <button type="button" className="secondary-button" onClick={()=>setRestoreOpen(true)} disabled={cloud.phase !== "idle"}>استعادة نسخة</button>
      </section>
      {restoreOpen && <LocalRestoreDialog onClose={()=>setRestoreOpen(false)} />}
    </>
  );
}
