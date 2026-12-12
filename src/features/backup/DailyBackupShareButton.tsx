import { useState } from "react";
import { sharePlainLocalBackupFile } from "./engine";
import { backupErrorMessage } from "./types";

export default function DailyBackupShareButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleShare() {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await sharePlainLocalBackupFile();
      if (result === "cancelled") setMessage("تم إلغاء المشاركة؛ بقيت النسخة غير مرفوعة.");
      else if (result === "shared") setMessage("تمت مشاركة نسخة JSON غير مشفرة. اختر Google Drive من شاشة المشاركة إن رغبت.");
      else setMessage("تم تنزيل نسخة JSON غير مشفرة مباشرة.");
    } catch (caught) { setError(backupErrorMessage(caught)); } finally { setBusy(false); }
  }

  return (
    <span className="daily-backup-share-wrap">
      <button
        type="button"
        className="daily-backup-share-button"
        onClick={() => void handleShare()}
        disabled={busy}
        title="ينشئ JSON غير مشفر من Snapshot المحلي ويستدعي مشاركة الهاتف، مع fallback للتنزيل"
      >
        {busy ? "جارٍ تجهيز البيانات..." : "رفع البيانات على الدرايف"}
      </button>
      {error && <small className="daily-backup-feedback daily-backup-error" role="alert">{error}</small>}
      {message && <small className="daily-backup-feedback" role="status">{message}</small>}
    </span>
  );
}