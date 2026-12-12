import { useEffect, useState } from "react";
import RestoreDialog from "./RestoreDialog";
import {
  backupNow,
  connectCloudBackup,
  disconnectCloudBackup,
  initializeCloudBackup,
  lockBackupPassphrase,
  setupOrUnlockPassphrase,
  subscribeCloudBackup,
  unlockBackupPassphrase
} from "./engine";
import { useCloudBackup } from "./useCloudBackup";
import { backupErrorMessage } from "./types";

const dateFormatter = new Intl.DateTimeFormat("ar-u-nu-latn", {
  dateStyle: "medium",
  timeStyle: "short"
});

function formatDateTime(value: number | null): string {
  if (!value) return "لم يتم بعد";
  return dateFormatter.format(new Date(value));
}

export default function CloudBackupCard() {
  const cloud = useCloudBackup();
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [keyAck, setKeyAck] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [disconnectConfirm, setDisconnectConfirm] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void initializeCloudBackup().catch((caught) => {
      setError(backupErrorMessage(caught));
    });
    return subscribeCloudBackup(() => undefined);
  }, []);

  const authLabel = cloud.auth === "connected"
    ? "مرتبط بحساب Google"
    : cloud.auth === "needs-reauth"
      ? "يلزم إعادة الربط"
      : "غير مرتبط";

  const activityLabel = cloud.phase === "backing-up"
    ? "جارٍ رفع النسخة..."
    : cloud.phase === "restoring"
      ? "جارٍ الاستعادة..."
      : cloud.state.hasPendingChanges
        ? "توجد تغييرات معلقة"
        : cloud.state.lastBackupAt
          ? "كل التغييرات محفوظة"
          : "لم تتم أي نسخة بعد";

  const canBackup = cloud.auth === "connected"
    && cloud.keyStatus === "unlocked"
    && cloud.phase === "idle";

  async function handleKeySubmit(event: React.FormEvent) {
    event.preventDefault();
    setKeyError("");
    setMessage("");
    setError("");

    if (cloud.keyStatus === "none" && passphrase !== confirmPassphrase) {
      setKeyError("مفتاح الاستعادة وتأكيده غير متطابقين.");
      return;
    }
    if (cloud.keyStatus === "none" && !keyAck) {
      setKeyError("أكّد أنك تفهم أن فقدان المفتاح يجعل النسخ غير قابلة للاستعادة.");
      return;
    }

    setKeyBusy(true);
    try {
      if (cloud.keyStatus === "none") {
        await setupOrUnlockPassphrase(passphrase);
        setMessage("تم إعداد مفتاح الاستعادة. احفظه في مكان آمن خارج الهاتف.");
      } else {
        const ok = await unlockBackupPassphrase(passphrase);
        if (!ok) {
          setKeyError("مفتاح الاستعادة غير صحيح.");
          return;
        }
        setMessage("تم فتح مفتاح الاستعادة لهذه الجلسة.");
      }
      setPassphrase("");
      setConfirmPassphrase("");
      setKeyAck(false);
    } catch (caught) {
      setKeyError(backupErrorMessage(caught));
    } finally {
      setKeyBusy(false);
    }
  }

  async function handleConnect() {
    setConnectBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await connectCloudBackup();
      if (!result.ok) {
        setError(result.error ?? "تعذر ربط Google Drive.");
        return;
      }
      if (result.needsKey) {
        setMessage("تم ربط Google Drive. أدخل مفتاح الاستعادة لبدء رفع النسخ.");
      } else if (result.backedUp) {
        setMessage("تم ربط Google Drive ورفع أول نسخة مشفرة بنجاح.");
      } else {
        setMessage("تم ربط Google Drive، لكن أول نسخة لم تكتمل بعد. راجع الخطأ أدناه.");
      }
    } catch (caught) {
      setError(backupErrorMessage(caught));
    } finally {
      setConnectBusy(false);
    }
  }

  async function handleBackupNow() {
    setBackupBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await backupNow("manual");
      if (!result.ok) {
        setError(result.error ?? "تعذر رفع النسخة.");
        return;
      }
      setMessage("تم رفع النسخة المشفرة والتحقق منها بنجاح.");
    } catch (caught) {
      setError(backupErrorMessage(caught));
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!disconnectConfirm) {
      setDisconnectConfirm(true);
      return;
    }
    setConnectBusy(true);
    setError("");
    setMessage("");
    try {
      await disconnectCloudBackup();
      setDisconnectConfirm(false);
      setMessage("تم فصل Google Drive. البيانات المحلية وملفات Drive السابقة كما هي.");
    } catch (caught) {
      setError(backupErrorMessage(caught));
    } finally {
      setConnectBusy(false);
    }
  }

  const combinedError = error || cloud.state.lastError;
  const warning = cloud.state.lastWarning;

  return (
    <>
      <section className="cloud-backup-card" aria-labelledby="cloud-backup-title">
        <div className="cloud-backup-heading">
          <div>
            <span className="backup-badge">اختياري — لا يوقف البيع أو المخزون</span>
            <h3 id="cloud-backup-title">النسخ السحابي — Google Drive</h3>
            <p>
              نسخة كاملة مشفرة من بيانات هذا الجهاز إلى مجلد ظاهر في حسابك،
              لاستعادتها على هاتف جديد. IndexedDB يظل المصدر الوحيد للعمل اليومي.
            </p>
          </div>
          <span className={`backup-connection backup-auth-${cloud.auth}`}>{authLabel}</span>
        </div>

        {!cloud.googleConfigured && (
          <div className="backup-setup-note" role="status">
            <strong>إعداد Google Cloud مطلوب قبل الربط.</strong>
            <p>
              ضع <code>VITE_GOOGLE_CLIENT_ID</code> في ملف <code>.env.local</code> ثم أعد تشغيل
              التطبيق. راجع <code>docs/GOOGLE_DRIVE_SETUP.md</code> للخطوات الدقيقة.
              النسخ المحلي والتشفير يعملان بعد ضبط المفتاح، لكن الرفع إلى Drive لن يعمل قبل الإعداد.
            </p>
          </div>
        )}

        {!cloud.secureContext && (
          <div className="backup-warning" role="alert">
            هذا الاتصال غير آمن. تشفير النسخ وGoogle OAuth يحتاجان <strong>HTTPS</strong> أو
            <strong> localhost</strong>، ولا يعملان عبر عنوان IP محلي على HTTP.
          </div>
        )}

        <div className="backup-status-grid">
          <div className="backup-status-item">
            <span>الاتصال بالإنترنت</span>
            <strong className={cloud.online ? "status-good" : "status-bad"}>
              {cloud.online ? "متصل" : "غير متصل"}
            </strong>
          </div>
          <div className="backup-status-item">
            <span>حالة النسخ</span>
            <strong>{activityLabel}</strong>
          </div>
          <div className="backup-status-item">
            <span>آخر نسخة ناجحة</span>
            <strong>{formatDateTime(cloud.state.lastBackupAt)}</strong>
          </div>
          <div className="backup-status-item">
            <span>آخر تعديل محلي</span>
            <strong>{formatDateTime(cloud.state.lastLocalChangeAt)}</strong>
          </div>
          <div className="backup-status-item">
            <span>التغييرات المعلقة</span>
            <strong className={cloud.state.hasPendingChanges ? "status-pending" : "status-good"}>
              {cloud.state.hasPendingChanges ? `${cloud.state.pendingChangeCount || 1} تغيير معلّق` : "لا شيء"}
            </strong>
          </div>
          <div className="backup-status-item">
            <span>مفتاح الاستعادة</span>
            <strong>
              {cloud.keyStatus === "none"
                ? "لم يُضبط"
                : cloud.keyStatus === "locked"
                  ? "مغلق لهذه الجلسة"
                  : "مفتوح لهذه الجلسة"}
            </strong>
          </div>
        </div>

        {(cloud.config.accountEmail || cloud.config.accountName || cloud.folderUrl) && (
          <div className="backup-account-line">
            <span>
              الحساب: <strong dir="ltr">{cloud.config.accountEmail || cloud.config.accountName || "حساب Google"}</strong>
            </span>
            {cloud.config.folderName && <span>المجلد: <strong>{cloud.config.folderName}</strong></span>}
            {cloud.folderUrl && (
              <a href={cloud.folderUrl} target="_blank" rel="noreferrer">فتح مجلد النسخ في Drive</a>
            )}
          </div>
        )}

        <section className="backup-key-box" aria-labelledby="backup-key-title">
          <div className="backup-key-heading">
            <div>
              <h4 id="backup-key-title">مفتاح الاستعادة</h4>
              <p>
                مفتاح سري تعرفه أنت فقط، يُشتق منه مفتاح التشفير AES-GCM ولا يُحفظ في أي مكان.
                تحتاجه عند الاستعادة على جهاز جديد.
              </p>
            </div>
          </div>

          {cloud.keyStatus === "none" ? (
            <form className="backup-key-form" onSubmit={handleKeySubmit}>
              <label>
                مفتاح استعادة جديد
                <input
                  type="password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  minLength={8}
                  maxLength={200}
                  autoComplete="new-password"
                  placeholder="8 أحرف على الأقل — يُفضّل 12 أو أكثر"
                  disabled={keyBusy}
                />
              </label>
              <label>
                تأكيد مفتاح الاستعادة
                <input
                  type="password"
                  value={confirmPassphrase}
                  onChange={(event) => setConfirmPassphrase(event.target.value)}
                  minLength={8}
                  maxLength={200}
                  autoComplete="new-password"
                  disabled={keyBusy}
                />
              </label>
              <label className="backup-ack">
                <input
                  type="checkbox"
                  checked={keyAck}
                  onChange={(event) => setKeyAck(event.target.checked)}
                  disabled={keyBusy}
                />
                <span>
                  أفهم أن فقدان هذا المفتاح يعني أن النسخ المشفرة قد تصبح غير قابلة للاستعادة،
                  ولا يمكن للمطور استعارتها.
                </span>
              </label>
              <button type="submit" className="secondary-button" disabled={keyBusy || passphrase.length < 8}>
                {keyBusy ? "جارٍ إعداد المفتاح..." : "تفعيل مفتاح الاستعادة"}
              </button>
            </form>
          ) : cloud.keyStatus === "locked" ? (
            <form className="backup-key-form backup-key-unlock" onSubmit={handleKeySubmit}>
              <label>
                أدخل مفتاح الاستعادة لفتح النسخ التلقائي هذه الجلسة
                <input
                  type="password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  autoComplete="current-password"
                  disabled={keyBusy}
                />
              </label>
              <button type="submit" className="secondary-button" disabled={keyBusy || !passphrase}>
                {keyBusy ? "جارٍ التحقق..." : "فتح المفتاح"}
              </button>
            </form>
          ) : (
            <div className="backup-key-open">
              <span className="backup-key-open-badge">المفتاح مفتوح لهذه الجلسة</span>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  lockBackupPassphrase();
                  setMessage("تم قفل مفتاح الاستعادة. لن تُرفع نسخ تلقائية حتى تفتحه مجددًا.");
                }}
              >
                قفل المفتاح
              </button>
            </div>
          )}

          {keyError && <p className="form-error" role="alert">{keyError}</p>}
        </section>

        <div className="backup-actions">
          <button
            type="button"
            className="primary-button"
            onClick={() => void handleConnect()}
            disabled={connectBusy || !cloud.googleConfigured || !cloud.secureContext}
          >
            {connectBusy
              ? "جارٍ الربط..."
              : cloud.auth === "connected"
                ? "تحديث اتصال Google"
                : cloud.auth === "needs-reauth"
                  ? "إعادة الربط بـ Google"
                  : "ربط Google Drive"}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void handleBackupNow()}
            disabled={!canBackup || backupBusy}
            title={cloud.keyStatus !== "unlocked" ? "أدخل مفتاح الاستعادة أولًا" : undefined}
          >
            {backupBusy || cloud.phase === "backing-up" ? "جارٍ النسخ..." : "نسخ الآن"}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setRestoreOpen(true)}
            disabled={cloud.auth !== "connected" || cloud.phase !== "idle"}
          >
            استعادة نسخة
          </button>
          <button
            type="button"
            className={disconnectConfirm ? "danger-button" : "secondary-button"}
            onClick={() => void handleDisconnect()}
            disabled={connectBusy || cloud.auth === "disconnected"}
          >
            {disconnectConfirm ? "تأكيد فصل Google Drive" : "فصل Google Drive"}
          </button>
        </div>

        {disconnectConfirm && (
          <p className="backup-disconnect-note">
            الفصل يمنع الرفع التلقائي ويمسح إعداد الاتصال المحلي فقط. بيانات الكافيه وملفات
            Drive السابقة تبقى كما هي. اضغط زر التأكيد مرة أخرى للمتابعة.
          </p>
        )}

        {combinedError && <p className="form-error" role="alert">{combinedError}</p>}
        {warning && <p className="backup-warning" role="status">{warning}</p>}
        {message && <p className="form-success" role="status">{message}</p>}

        <ul className="backup-notes">
          <li>النسخة تحتوي بيانات المستخدمين ورموز الدخول المشتقة؛ لذلك تُرفع مشفرة دائمًا.</li>
          <li>التطبيق لا يرفع نصًا صريحًا، ولا يطلب كلمة مرور Google داخل التطبيق.</li>
          <li>الرفع التلقائي يعمل فقط والتطبيق مفتوح ومتصل ومفتاح الاستعادة مفتوح. لا يوجد وعد برفع بعد إغلاق التطبيق.</li>
          <li>هذا نسخ باتجاه واحد، وليس مزامنة ثنائية أو دمجًا بين أجهزة متعددة.</li>
          <li>في كل مرة تُنشأ نسخة، يُحتفظ بأحدث نسخة وأحدث نسخة من كل يوم لآخر 7 أيام.</li>
        </ul>
      </section>

      {restoreOpen && <RestoreDialog onClose={() => setRestoreOpen(false)} />}
    </>
  );
}
