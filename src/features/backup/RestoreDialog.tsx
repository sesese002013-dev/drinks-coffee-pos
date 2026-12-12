import { useEffect, useState } from "react";
import { BackupError, backupErrorMessage, type BackupFileInfo, type RestoreCandidate } from "./types";
import { listCloudBackups, prepareRestore, restoreFromCandidate } from "./engine";
import { useCloudBackup } from "./useCloudBackup";

const dateFormatter = new Intl.DateTimeFormat("ar-u-nu-latn", {
  dateStyle: "medium",
  timeStyle: "short"
});

function formatDate(value: string | number): string {
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? "تاريخ غير معروف" : dateFormatter.format(date);
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "حجم غير معروف";
  if (size < 1024) return `${size} بايت`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} كيلوبايت`;
  return `${(size / (1024 * 1024)).toFixed(1)} ميجابايت`;
}

export default function RestoreDialog({ onClose }: { onClose: () => void }) {
  const cloud = useCloudBackup();
  const [files, setFiles] = useState<BackupFileInfo[]>([]);
  const [selectedFileId, setSelectedFileId] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [candidate, setCandidate] = useState<RestoreCandidate | null>(null);
  const [done, setDone] = useState(false);

  const selectedFile = files.find((file) => file.id === selectedFileId) ?? null;

  async function loadFiles() {
    setLoading(true);
    setError("");
    try {
      const next = await listCloudBackups();
      setFiles(next);
      setSelectedFileId((current) => current || next[0]?.id || "");
    } catch (caught) {
      setError(backupErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFiles();
    // يعمل مرة واحدة عند فتح النافذة.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handlePrepare() {
    if (!selectedFile || busy) return;
    setBusy(true);
    setError("");
    try {
      const prepared = await prepareRestore(
        selectedFile,
        cloud.keyStatus === "unlocked" ? undefined : passphrase.trim() || undefined
      );
      setCandidate(prepared);
      setPassphrase("");
      setNeedsPassphrase(false);
    } catch (caught) {
      setCandidate(null);
      if (caught instanceof BackupError && caught.code === "no-key") {
        setNeedsPassphrase(true);
        setError("هذه النسخة مشفرة. أدخل مفتاح الاستعادة ثم أعد الفحص.");
      } else {
        setError(backupErrorMessage(caught));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    if (!candidate || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await restoreFromCandidate(candidate);
      if (!result.ok) {
        setError(result.error ?? "تعذرت الاستعادة.");
        return;
      }
      setDone(true);
      window.setTimeout(() => window.location.reload(), 1800);
    } catch (caught) {
      setError(backupErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="restore-overlay" role="presentation">
      <section
        className="restore-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-title"
      >
        <div className="restore-heading">
          <div>
            <span className="restore-chip">Google Drive أو ملف</span>
            <h3 id="restore-title">استعادة نسخة من Google Drive</h3>
            <p>اختر نسخة ثم افحصها. لن تُكتب أي بيانات قبل التأكيد، ولن يُطلب مفتاح للنسخ غير المشفرة.</p>
          </div>
          <button
            type="button"
            className="restore-close"
            onClick={onClose}
            disabled={busy || done}
            aria-label="إغلاق نافذة الاستعادة"
          >
            ×
          </button>
        </div>

        {done ? (
          <div className="restore-success" role="status">
            <strong>تمت الاستعادة بنجاح.</strong>
            <p>سيُعاد تحميل التطبيق الآن لتسجيل الدخول بحسابات النسخة المستعادة.</p>
          </div>
        ) : (
          <>
            <div className="restore-toolbar">
              <span>{loading ? "جارٍ تحميل القائمة..." : `${files.length} نسخة متاحة`}</span>
              <button type="button" className="text-button" onClick={() => void loadFiles()} disabled={busy || loading}>
                تحديث القائمة
              </button>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}
            {loading && <p className="restore-empty">جارٍ جلب النسخ من Google Drive...</p>}
            {!loading && files.length === 0 && (
              <p className="restore-empty">لا توجد نسخ احتياطية في مجلد Drive المرتبط.</p>
            )}

            {files.length > 0 && (
              <ul className="restore-list" aria-label="النسخ المتاحة">
                {files.map((file) => (
                  <li key={file.id}>
                    <label className={selectedFileId === file.id ? "restore-item selected" : "restore-item"}>
                      <input
                        type="radio"
                        name="restore-file"
                        value={file.id}
                        checked={selectedFileId === file.id}
                        onChange={() => {
                          setSelectedFileId(file.id);
                          setCandidate(null);
                          setError("");
                          setPassphrase("");
                          setNeedsPassphrase(false);
                        }}
                        disabled={busy}
                      />
                      <span>
                        <strong dir="ltr">{file.name}</strong>
                        <small>{formatDate(file.createdTime)} · {formatBytes(file.size)}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}

            {candidate ? (
              <div className="restore-preview" aria-label="بيانات النسخة المختارة">
                <h4>ملخص النسخة بعد فحصها</h4>
                <dl>
                  <div><dt>التاريخ</dt><dd>{formatDate(candidate.snapshot.createdAt)}</dd></div>
                  <div><dt>اسم الكافيه في النسخة</dt><dd>{candidate.snapshot.shopName}</dd></div>
                  <div><dt>إصدار التطبيق</dt><dd>{candidate.snapshot.appVersion}</dd></div>
                  <div><dt>نوع النسخة</dt><dd>{candidate.envelope ? "مشفرة" : "غير مشفرة — بدون مفتاح"}</dd></div>
                  <div><dt>الفواتير</dt><dd>{candidate.snapshot.counts.invoices}</dd></div>
                  <div><dt>المنتجات</dt><dd>{candidate.snapshot.counts.drinkProducts + candidate.snapshot.counts.coffeeWeightProducts}</dd></div>
                  <div><dt>الخامات</dt><dd>{candidate.snapshot.counts.inventoryItems}</dd></div>
                  <div><dt>المستخدمون</dt><dd>{candidate.snapshot.counts.users}</dd></div>
                  <div><dt>سجل النشاط</dt><dd>{candidate.snapshot.counts.auditLog}</dd></div>
                </dl>
                <div className="restore-danger" role="alert">
                  <strong>تحذير: الاستعادة تستبدل كل بيانات هذا الجهاز.</strong>
                  <p>
                    ستُحذف المنتجات والمخزون والفواتير والمستخدمين الحاليين، وتعود بيانات النسخة
                    ورموز الدخول كما كانت وقت إنشائها. لا توجد مزامنة أو دمج بين النسختين.
                  </p>
                  {candidate.snapshot.shopName.trim() !== cloud.shopName.trim() && (
                    <p className="restore-mismatch">
                      اسم الكافيه في النسخة مختلف عن الكافيه الحالي. تأكد أنك تستعيد النسخة الصحيحة.
                    </p>
                  )}
                </div>
                <p className="restore-safety-note">
                  سيُحاول التطبيق تنزيل نسخة أمان من البيانات الحالية قبل الاستبدال.
                </p>
                <div className="restore-actions">
                  <button
                    type="button"
                    className="primary-button restore-confirm"
                    onClick={() => void handleRestore()}
                    disabled={busy}
                  >
                    {busy ? "جارٍ الاستعادة..." : "استعادة واستبدال البيانات"}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      setCandidate(null);
                      setError("");
                    }}
                    disabled={busy}
                  >
                    اختيار نسخة أخرى
                  </button>
                </div>
              </div>
            ) : (
              <div className="restore-prepare">
                {needsPassphrase && cloud.keyStatus !== "unlocked" && (
                  <label>
                    مفتاح الاستعادة
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(event) => setPassphrase(event.target.value)}
                      autoComplete="current-password"
                      placeholder="مطلوب لهذه النسخة المشفرة فقط"
                      disabled={busy}
                      autoFocus
                    />
                  </label>
                )}
                {cloud.keyStatus === "unlocked" && (
                  <p className="restore-key-ready">مفتاح الاستعادة مفتوح لهذه الجلسة.</p>
                )}
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handlePrepare()}
                  disabled={!selectedFile || busy}
                >
                  {busy ? "جارٍ فحص النسخة..." : needsPassphrase ? "فحص النسخة وفك التشفير" : "فحص النسخة"}
                </button>
                {!needsPassphrase && <small className="field-help">النسخة غير المشفرة تُفحص وتُستعاد مباشرة دون مفتاح. إن كانت مشفرة سيظهر حقل المفتاح بعد الفحص.</small>}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
