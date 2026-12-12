import type { ReactNode } from "react";
import { formatMoney } from "../lib/money";

export type LedgerStatementKind = "charge" | "payment";

export interface LedgerStatementRow {
  id: string;
  date: number;
  reference: string;
  description: string;
  kind: LedgerStatementKind;
  kindLabel: string;
  amountMinor: number;
  balanceMinor: number;
  paidMinor?: number;
  remainingMinor?: number;
  onDelete?: () => void;
}

export interface LedgerStatementAction {
  key: string;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}

interface StatementTransaction {
  id: string;
  kind: LedgerStatementKind;
  amountMinor: number;
  createdAt: number;
  note: string;
  invoiceId?: string;
}

const dateFormatter = new Intl.DateTimeFormat("ar-u-nu-latn", { dateStyle: "short", timeStyle: "short" });

function formatDate(timestamp: number): string {
  return dateFormatter.format(new Date(timestamp));
}

export function buildLedgerStatementRows(
  transactions: StatementTransaction[],
  labels: { charge: string; payment: string },
  onDelete?: (transactionId: string) => void
): LedgerStatementRow[] {
  const paidByInvoice = new Map<string, number>();
  for (const transaction of transactions) {
    if (transaction.kind === "payment" && transaction.invoiceId) {
      paidByInvoice.set(transaction.invoiceId, (paidByInvoice.get(transaction.invoiceId) ?? 0) + transaction.amountMinor);
    }
  }
  let balanceMinor = 0;
  return [...transactions]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((transaction) => {
      balanceMinor += transaction.kind === "charge" ? transaction.amountMinor : -transaction.amountMinor;
      const paidMinor = transaction.kind === "charge" && transaction.invoiceId ? Math.min(transaction.amountMinor, paidByInvoice.get(transaction.invoiceId) ?? 0) : undefined;
      return {
        id: transaction.id,
        date: transaction.createdAt,
        reference: transaction.invoiceId ? "مرتبطة بفاتورة" : "حركة يدوية",
        description: transaction.note || (transaction.kind === "charge" ? labels.charge : labels.payment),
        kind: transaction.kind,
        kindLabel: transaction.kind === "charge" ? labels.charge : labels.payment,
        amountMinor: transaction.amountMinor,
        balanceMinor,
        paidMinor,
        remainingMinor: paidMinor === undefined ? undefined : Math.max(0, transaction.amountMinor - paidMinor),
        onDelete: !transaction.invoiceId && onDelete ? () => onDelete(transaction.id) : undefined
      };
    });
}

export default function LedgerStatement({
  name,
  currency,
  totalMinor,
  paidMinor,
  balanceMinor,
  rows,
  actions,
  children
}: {
  name: string;
  currency: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  rows: LedgerStatementRow[];
  actions: LedgerStatementAction[];
  children?: ReactNode;
}) {
  const balanceTone = balanceMinor > 0 ? " is-due" : balanceMinor < 0 ? " is-credit" : " is-settled";
  return (
    <section className="ledger-statement" aria-label={`كشف حساب ${name}`}>
      <header className="ledger-statement-heading"><strong>كشف حساب</strong><span>{name}</span></header>
      <div className="ledger-statement-summary">
        <div><span>الإجمالي</span><strong>{formatMoney(totalMinor, currency)}</strong></div>
        <div><span>المدفوع / المحصّل</span><strong>{formatMoney(paidMinor, currency)}</strong></div>
        <div className={`ledger-statement-due${balanceTone}`}><span>المتبقي الحالي</span><strong>{formatMoney(balanceMinor, currency)}</strong></div>
      </div>
      {actions.length > 0 && <div className="ledger-statement-actions">{actions.map((action) => <button key={action.key} type="button" className={`${action.primary ? "primary-button" : "secondary-button"} ledger-statement-action`} onClick={action.onClick} disabled={action.disabled}>{action.label}</button>)}</div>}
      {children}
      {rows.length === 0 ? <p className="ledger-statement-empty">لا توجد حركات.</p> : <div className="ledger-statement-table-wrap" tabIndex={0} aria-label="حركات كشف الحساب">
        <table className="ledger-statement-table">
          <thead><tr><th scope="col">التاريخ / المرجع</th><th scope="col">البيان</th><th scope="col">القيمة</th><th scope="col">الرصيد</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className={row.kind === "payment" ? "is-payment" : "is-charge"}>
            <td><span className="ledger-statement-date">{formatDate(row.date)}</span><small>{row.reference}</small></td>
            <td><span className={`ledger-statement-type ${row.kind}`}>{row.kindLabel}</span><small>{row.description}</small>{row.paidMinor !== undefined && row.remainingMinor !== undefined && <small className="ledger-statement-invoice-split">المدفوع {formatMoney(row.paidMinor, currency)} · الباقي {formatMoney(row.remainingMinor, currency)}</small>}{row.onDelete && <button type="button" className="text-button ledger-statement-delete" onClick={row.onDelete}>حذف</button>}</td>
            <td className="ledger-statement-value">{formatMoney(row.amountMinor, currency)}</td>
            <td className="ledger-statement-balance">{formatMoney(row.balanceMinor, currency)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  );
}
