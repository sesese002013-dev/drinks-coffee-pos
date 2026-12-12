import {
  DEVELOPER_NAME,
  DEVELOPER_PHONE,
  DEVELOPER_WHATSAPP_URL
} from "../lib/developer";

export default function DeveloperCredit({ compact = false }: { compact?: boolean }) {
  return (
    <p className={compact ? "developer-credit compact" : "developer-credit"}>
      <span>تصميم وبرمجة {DEVELOPER_NAME}</span>
      <span className="developer-credit-links">
        <a href={`tel:${DEVELOPER_PHONE}`} dir="ltr">{DEVELOPER_PHONE}</a>
        <a href={DEVELOPER_WHATSAPP_URL} target="_blank" rel="noreferrer">واتساب</a>
      </span>
    </p>
  );
}
