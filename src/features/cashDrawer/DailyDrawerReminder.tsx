import { useEffect, useRef, useState } from "react";
import { formatMoney } from "../../lib/money";
import { invoiceMoney } from "../invoices/types";
import { loadInvoices } from "../invoices/invoiceRepo";
import { getCashDrawerSnapshot } from "../cashDrawer/cashDrawerRepo";

const AUTO_DISMISS_MS = 4500;
const EXIT_MS = 240;
const SHOWN_DATE_KEY = "cafe-daily-drawer-reminder-date";

function localDateKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function buildMessage(invoiceCount: number, totalMinor: number, paidMinor: number, drawerMinor: number, currency: string): string {
  if (invoiceCount === 0 && totalMinor === 0 && paidMinor === 0 && drawerMinor === 0) {
    return "لا توجد فواتير أو كاش مسجل اليوم بعد. ابدأ بمراجعة الدرج، ثم طابق الكاش مع الفواتير بعد أول عملية.";
  }
  if (invoiceCount === 0) {
    return `لا توجد فواتير اليوم بعد، والكاش المسجل في الدرج ${formatMoney(drawerMinor, currency)}. راجعه واستلم/اسحب النقدية قبل أول حركة.`;
  }
  return `اليوم ${invoiceCount} فاتورة بإجمالي ${formatMoney(totalMinor, currency)} ومحصّل ${formatMoney(paidMinor, currency)}. راجع الكاش في الدرج (${formatMoney(drawerMinor, currency)}) مع الفواتير واستلام/مراجعة الدرج.`;
}

export default function DailyDrawerReminder({ currency = "EGP" }: { currency?: string }) {
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const [message, setMessage] = useState("");
  const autoTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  function clearTimers(): void {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }

  function hide(): void {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    setClosing(true);
    exitTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setClosing(false);
      exitTimerRef.current = null;
    }, EXIT_MS);
  }

  useEffect(() => {
    let active = true;
    const today = localDateKey();
    try {
      if (window.localStorage.getItem(SHOWN_DATE_KEY) === today) return;
    } catch {
      // إذا تعذر التخزين نعرض التذكير مرة واحدة في هذه الجلسة.
    }

    async function load(): Promise<void> {
      let nextMessage = buildMessage(0, 0, 0, 0, currency);
      try {
        const [snapshot, invoices] = await Promise.all([getCashDrawerSnapshot(), loadInvoices()]);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayInvoices = invoices.filter((invoice) => invoice.createdAt >= startOfToday.getTime());
        const totalMinor = todayInvoices.reduce((sum, invoice) => sum + invoiceMoney(invoice).totalMinor, 0);
        const paidMinor = todayInvoices.reduce((sum, invoice) => sum + invoiceMoney(invoice).paidMinor, 0);
        nextMessage = buildMessage(todayInvoices.length, totalMinor, paidMinor, snapshot.totalRecordedMinor, currency);
      } catch {
        // نص افتراضي هادئ عند تعذر قراءة الأرقام.
      }
      if (!active) return;
      try {
        window.localStorage.setItem(SHOWN_DATE_KEY, today);
      } catch {
        // يظل العرض مرة واحدة في الجلسة الحالية.
      }
      setMessage(nextMessage);
      setVisible(true);
      setClosing(false);
      autoTimerRef.current = window.setTimeout(() => hide(), AUTO_DISMISS_MS);
    }

    void load();
    return () => {
      active = false;
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;

  return (
    <section
      className={closing ? "daily-drawer-notice is-closing" : "daily-drawer-notice"}
      role="status"
      aria-live="polite"
      aria-label="تذكير مراجعة الكاش والدرج"
    >
      <span className="daily-drawer-notice-icon" aria-hidden="true">س</span>
      <div className="daily-drawer-notice-body">
        <strong>مراجعة الكاش والدرج</strong>
        <p>{message}</p>
      </div>
      <button type="button" className="daily-drawer-notice-close" onClick={hide} aria-label="إخفاء تذكير الدرج" title="إخفاء">×</button>
    </section>
  );
}
