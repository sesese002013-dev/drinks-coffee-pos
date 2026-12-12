import { useEffect, useRef, useState } from "react";
import { getLocalBackupLastExportedSnapshotAt, loadBackupState } from "./stateRepo";
import { shouldShowDailyBackupReminder } from "./dailyBackupReminder";

const AUTO_DISMISS_MS = 4500;
const EXIT_MS = 240;
const DISMISSED_KEY = "cafe-daily-backup-notice-dismissed-at";

function readDismissedAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const value = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export default function DailyBackupNotice() {
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const changeAtRef = useRef<number | null>(null);
  const dismissedAtRef = useRef<number | null>(readDismissedAt());
  const shownAtRef = useRef<number | null>(null);
  const autoTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  function clearAutoTimer(): void {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }

  function clearExitTimer(): void {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }

  function hideToast(remember: boolean): void {
    clearAutoTimer();
    clearExitTimer();
    if (remember) {
      const changedAt = changeAtRef.current;
      if (changedAt !== null) {
        dismissedAtRef.current = changedAt;
        try {
          window.localStorage.setItem(DISMISSED_KEY, String(changedAt));
        } catch {
          // تجاهل تعذر التخزين؛ يظل الإخفاء ساريًا في الجلسة الحالية.
        }
      }
    }
    setClosing(true);
    exitTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setClosing(false);
      exitTimerRef.current = null;
    }, EXIT_MS);
  }

  function showToast(): void {
    clearAutoTimer();
    clearExitTimer();
    setVisible(true);
    setClosing(false);
    autoTimerRef.current = window.setTimeout(() => hideToast(true), AUTO_DISMISS_MS);
  }

  useEffect(() => {
    let active = true;

    async function check(): Promise<void> {
      try {
        const [backupState, lastExportedSnapshotAt] = await Promise.all([
          loadBackupState(),
          getLocalBackupLastExportedSnapshotAt()
        ]);
        if (!active) return;
        const changedAt = backupState.lastLocalChangeAt;
        changeAtRef.current = changedAt;
        const shouldShow = shouldShowDailyBackupReminder(changedAt, lastExportedSnapshotAt);
        if (!shouldShow || changedAt === null) {
          hideToast(false);
          return;
        }
        if (dismissedAtRef.current !== null && changedAt <= dismissedAtRef.current) return;
        if (shownAtRef.current === changedAt) return;
        shownAtRef.current = changedAt;
        showToast();
      } catch {
        if (active) hideToast(false);
      }
    }

    void check();
    window.addEventListener("cafe-backup-local-change", check);
    window.addEventListener("cafe-daily-backup-status-change", check);
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      active = false;
      window.removeEventListener("cafe-backup-local-change", check);
      window.removeEventListener("cafe-daily-backup-status-change", check);
      window.clearInterval(interval);
      clearAutoTimer();
      clearExitTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;

  return (
    <section
      className={closing ? "daily-backup-notice is-closing" : "daily-backup-notice"}
      role="status"
      aria-live="polite"
      aria-label="تنبيه نسخة اليوم"
    >
      <span className="daily-backup-notice-icon" aria-hidden="true">!</span>
      <div className="daily-backup-notice-body">
        <strong>توجد بيانات أو مدخلات جديدة اليوم لم تُرفع بعد.</strong>
        <p>تمت إضافة بيانات خلال اليوم ولم يتم إنشاء نسخة احتياطية محلية أو مشاركتها بعدها. اضغط «رفع البيانات على الدرايف» في الأسفل قبل الإغلاق آخر اليوم.</p>
      </div>
      <button type="button" className="daily-backup-notice-close" onClick={() => hideToast(true)} aria-label="إخفاء التنبيه" title="إخفاء">×</button>
    </section>
  );
}
