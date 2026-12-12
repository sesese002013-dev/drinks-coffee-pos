import type { ReactNode } from "react";
import LedgerStatement, { buildLedgerStatementRows } from "../../components/LedgerStatement";
import type { CustomerAccount } from "./customersRepo";

export default function CustomerStatement({
  account,
  currency,
  onCollect,
  onNewInvoice,
  onClose,
  onDeleteTransaction,
  children
}: {
  account: CustomerAccount;
  currency: string;
  onCollect: () => void;
  onNewInvoice: (customerId: string) => void;
  onClose: () => void;
  onDeleteTransaction: (transactionId: string) => void;
  children?: ReactNode;
}) {
  const rows = buildLedgerStatementRows(account.transactions, { charge: "مديونية", payment: "تحصيل" }, onDeleteTransaction);
  return <LedgerStatement
    name={account.name}
    currency={currency}
    totalMinor={account.chargesMinor}
    paidMinor={account.paymentsMinor}
    balanceMinor={account.balanceMinor}
    rows={rows}
    actions={[
      { key: "collect", label: "تحصيل", primary: true, onClick: onCollect },
      { key: "new-invoice", label: "فاتورة جديدة", onClick: () => onNewInvoice(account.id) },
      { key: "close", label: "إغلاق", onClick: onClose }
    ]}
  >{children}</LedgerStatement>;
}
