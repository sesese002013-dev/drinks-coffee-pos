export interface InvoiceComponent {
  inventoryItemId: string;
  name: string;
  quantity: number;
  unit: string;
}

export interface InvoiceLine {
  kind: "drink" | "coffee_weight";
  name: string;
  quantity: number;
  weightGrams: number;
  unitPriceMinor: number;
  totalMinor: number;
  components: InvoiceComponent[];
}

export interface Invoice {
  id: string;
  number: number;
  createdAt: number;
  customerId: string;
  customerName: string;
  currency: string;
  createdByUserId?: string;
  createdByName?: string;
  lines: InvoiceLine[];
  totalMinor: number;
  /** المبلغ المدفوع؛ الاختياري للتوافق مع الفواتير القديمة. */
  paidMinor?: number;
  /** وسيلة الدفع الاختيارية دون تغيير schema؛ cash / vodafone_cash / insta_pay / other + aliases. */
  paymentChannel?: string;
  /** المتبقي على العميل؛ الاختياري للفواتير القديمة / الزبون العابر. */
  remainingMinor?: number;
}

export function formatInvoiceNumber(number: number): string {
  return String(number).padStart(4, "0");
}

/** معادلة موحدة: الإجمالي ثابت، المدفوع لا يتجاوز الإجمالي، والباقي = الإجمالي − المدفوع. */
export function invoiceMoney(invoice: Pick<Invoice, "totalMinor" | "paidMinor" | "remainingMinor">) {
  const totalMinor = Math.max(0, invoice.totalMinor);
  const paidMinor = typeof invoice.paidMinor === "number"
    ? Math.min(totalMinor, Math.max(0, invoice.paidMinor))
    : typeof invoice.remainingMinor === "number"
      ? Math.max(0, totalMinor - invoice.remainingMinor)
      : totalMinor;
  return { totalMinor, paidMinor, remainingMinor: Math.max(0, totalMinor - paidMinor) };
}
