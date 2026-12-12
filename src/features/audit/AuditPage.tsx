import { useEffect, useMemo, useState } from "react";
import { loadAuditEntries } from "./auditRepo";
import { AUDIT_CATEGORY_LABELS, AUDIT_CATEGORY_OPTIONS, type AuditCategory, type AuditEntry } from "./types";

type Filter = "all" | AuditCategory;

function formatWhen(timestamp: number): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn", { dateStyle: "short", timeStyle: "short" }).format(new Date(timestamp));
}

export default function AuditPage({ embedded = false }: { embedded?: boolean }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let active = true;
    loadAuditEntries()
      .then((rows) => {
        if (active) setEntries(rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل السجل");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(
    () => (filter === "all" ? entries : entries.filter((entry) => entry.category === filter)),
    [entries, filter]
  );

  const counters = useMemo(() => {
    const map = new Map<AuditCategory, number>();
    for (const entry of entries) {
      map.set(entry.category, (map.get(entry.category) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  return (
    <section
      className={embedded ? "audit-panel" : "catalog-page audit-page"}
      aria-label={embedded ? "سجل النشاط" : undefined}
      aria-labelledby={embedded ? undefined : "audit-title"}
    >
      {!embedded && (
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="audit-title">سجل النشاط</h2>
          <p>كل عملية مسجلة باسم من نفّذها: من أضاف أو عدّل أو حذف منتجًا، خامة، وصفة، مستخدمًا أو إعدادًا، ومن حفظ فاتورة.</p>
        </div>
      )}

      <div className="inventory-summary">
        <span><strong>{entries.length}</strong> حركة</span>
        <span><strong>{counters.get("invoice") ?? 0}</strong> فاتورة</span>
        <span><strong>{(counters.get("product") ?? 0) + (counters.get("inventory") ?? 0) + (counters.get("recipe") ?? 0)}</strong> تعديل كتالوج</span>
      </div>

      <div className="audit-filters" role="group" aria-label="تصفية السجل">
        <button
          type="button"
          className={filter === "all" ? "chip active" : "chip"}
          onClick={() => setFilter("all")}
        >
          الكل
        </button>
        {AUDIT_CATEGORY_OPTIONS.map((option) => (
          <button
            type="button"
            key={option.key}
            className={filter === option.key ? "chip active" : "chip"}
            onClick={() => setFilter(option.key)}
          >
            {option.label}
            <span className="chip-count">{counters.get(option.key) ?? 0}</span>
          </button>
        ))}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {loading ? (
        <p className="catalog-empty">جارٍ تحميل السجل...</p>
      ) : visible.length === 0 ? (
        <div className="catalog-empty">
          <strong>لا توجد حركات بعد</strong>
          <span>أي إضافة أو تعديل أو بيع سيظهر هنا مباشرة.</span>
        </div>
      ) : (
        <ul className="audit-list">
          {visible.map((entry) => (
            <li className="audit-row" key={entry.id}>
              <div className="audit-row-head">
                <span className={`audit-category audit-${entry.category}`}>
                  {AUDIT_CATEGORY_LABELS[entry.category]}
                </span>
                <time className="audit-time" dateTime={new Date(entry.createdAt).toISOString()}>
                  {formatWhen(entry.createdAt)}
                </time>
              </div>
              <strong className="audit-summary">{entry.summary}</strong>
              <span className="audit-by">
                <span className="audit-by-label">بواسطة</span>
                {entry.userName}
              </span>
            </li>
          ))}
        </ul>
      )}

      {!loading && entries.length >= 300 && (
        <p className="audit-note">يُعرض آخر 300 حركة. الأقدم تُحذف تلقائيًا عند تجاوز هذا الحد.</p>
      )}
    </section>
  );
}
