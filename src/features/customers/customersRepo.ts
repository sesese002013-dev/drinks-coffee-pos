import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { requireDeletePermission } from "../users/deleteAuthorization";

export const CUSTOMERS_META_KEY = "customers-ledger-customers";
export const CUSTOMER_TRANSACTIONS_META_KEY = "customers-ledger-transactions";

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export type CustomerTransactionKind = "charge" | "payment";

export interface CustomerTransaction {
  id: string;
  customerId: string;
  kind: CustomerTransactionKind;
  amountMinor: number;
  createdAt: number;
  note: string;
  invoiceId?: string;
  createdByName?: string;
}

export interface CustomerAccount extends Customer {
  chargesMinor: number;
  paymentsMinor: number;
  balanceMinor: number;
  transactions: CustomerTransaction[];
}

export interface CustomerTransactionInput {
  customerId: string;
  kind: CustomerTransactionKind;
  amountMinor: number;
  note?: string;
  invoiceId?: string;
  createdByName?: string;
}

function parseRows<T>(value: string | undefined): T[] {
  if (!value) return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed as T[] : []; } catch { return []; }
}

async function readMeta<T>(key: string): Promise<T[]> { const row=await db.appMeta.get(key); return parseRows<T>(row?.value); }
async function writeMeta<T>(key: string, value: T[]): Promise<void> { await db.appMeta.put({id:key,value:JSON.stringify(value)}); }

function cleanName(value: unknown): string { return typeof value==="string" ? value.trim().replace(/\s+/g," ") : ""; }
function cleanOptional(value: unknown): string { return typeof value==="string" ? value.trim() : ""; }
function assertMoney(value: number): number { if(!Number.isSafeInteger(value)||value<=0) throw new Error("المبلغ يجب أن يكون عددًا صحيحًا موجبًا"); return value; }

export async function loadCustomers(): Promise<Customer[]> { return (await readMeta<Customer>(CUSTOMERS_META_KEY)).sort((a,b)=>a.name.localeCompare(b.name,"ar")); }
export async function loadCustomerTransactions(): Promise<CustomerTransaction[]> { return readMeta<CustomerTransaction>(CUSTOMER_TRANSACTIONS_META_KEY); }

export function balanceForCustomer(customerId: string, transactions: CustomerTransaction[]): { chargesMinor:number; paymentsMinor:number; balanceMinor:number } {
  let chargesMinor=0, paymentsMinor=0;
  for(const transaction of transactions) { if(transaction.customerId!==customerId) continue; if(transaction.kind==="charge") chargesMinor += transaction.amountMinor; else if(transaction.kind==="payment") paymentsMinor += transaction.amountMinor; }
  return { chargesMinor, paymentsMinor, balanceMinor: chargesMinor - paymentsMinor };
}

export async function removeOrphanCustomerTransactions(adminPin?: string): Promise<number> {
  await requireDeletePermission(adminPin, "تنظيف حركات عميل يتيمة");
  let removed = 0;
  await db.transaction("rw", db.appMeta, db.auditLog, async () => {
    const customers = await readMeta<Customer>(CUSTOMERS_META_KEY); const validCustomerIds = new Set(customers.map(customer=>customer.id));
    const transactions = await readMeta<CustomerTransaction>(CUSTOMER_TRANSACTIONS_META_KEY); const retained = transactions.filter(transaction => validCustomerIds.has(transaction.customerId)); removed = transactions.length - retained.length;
    if (removed > 0) { await writeMeta(CUSTOMER_TRANSACTIONS_META_KEY, retained); await logAudit("invoice", `تنظيف ${removed} حركة عميل يتيمة بدون عميل صالح`); }
  });
  if (removed > 0) await markLocalChange(); return removed;
}

export async function findOrphanCustomerTransactions(): Promise<CustomerTransaction[]> { const customers=await loadCustomers(); const ids=new Set(customers.map(customer=>customer.id)); const transactions=await loadCustomerTransactions(); return transactions.filter(transaction=>!ids.has(transaction.customerId)); }

export async function loadCustomerAccounts(): Promise<CustomerAccount[]> {
  const customers=await loadCustomers(); const transactions=await loadCustomerTransactions();
  return customers.map(customer=>({...customer,...balanceForCustomer(customer.id,transactions),transactions:transactions.filter(t=>t.customerId===customer.id).sort((a,b)=>b.createdAt-a.createdAt)}));
}

export async function saveCustomer(input: { id?: string; name: string; phone?: string; address?: string; note?: string }): Promise<Customer> {
  const name=cleanName(input.name); if(!name) throw new Error("اسم العميل مطلوب"); if(name.length>120) throw new Error("اسم العميل أطول من الحد المسموح");
  const customers=await readMeta<Customer>(CUSTOMERS_META_KEY); const id=input.id ?? randomId(); const current=customers.find(c=>c.id===id); const now=Date.now();
  const next: Customer={ id,name,phone:cleanOptional(input.phone).slice(0,50),address:cleanOptional(input.address).slice(0,300),note:cleanOptional(input.note).slice(0,300),createdAt:current?.createdAt ?? now,updatedAt:now };
  await writeMeta(CUSTOMERS_META_KEY,current ? customers.map(c=>c.id===id?next:c):[...customers,next]);
  await logAudit("invoice",`${current?"عدّل":"أضاف"} عميل «${name}»`); await markLocalChange(); return next;
}

export async function deleteCustomer(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف عميل");
  const customers=await readMeta<Customer>(CUSTOMERS_META_KEY); const current=customers.find(c=>c.id===id); if(!current) return;
  const transactions=await readMeta<CustomerTransaction>(CUSTOMER_TRANSACTIONS_META_KEY);
  if(transactions.some(t=>t.customerId===id)) throw new Error("لا يمكن حذف عميل لديه فواتير أو مدفوعات مسجلة");
  const invoices=await db.invoices.toArray(); if(invoices.some(invoice=>invoice.customerId===id)) throw new Error("لا يمكن حذف عميل لديه فواتير محفوظة");
  await writeMeta(CUSTOMERS_META_KEY,customers.filter(c=>c.id!==id)); await logAudit("invoice",`حذف عميل «${current.name}»`); await markLocalChange();
}

export async function recordCustomerTransaction(input: CustomerTransactionInput): Promise<CustomerTransaction> {
  if(input.kind!=="charge"&&input.kind!=="payment") throw new Error("نوع العملية غير صالح"); const amountMinor=assertMoney(input.amountMinor);
  const customers=await readMeta<Customer>(CUSTOMERS_META_KEY); const customer=customers.find(c=>c.id===input.customerId); if(!customer) throw new Error("العميل غير موجود");
  const transactions=await readMeta<CustomerTransaction>(CUSTOMER_TRANSACTIONS_META_KEY);
  const transaction: CustomerTransaction={ id:randomId(),customerId:customer.id,kind:input.kind,amountMinor,createdAt:Date.now(),note:cleanOptional(input.note).slice(0,300),invoiceId:input.invoiceId || undefined,createdByName:input.createdByName || undefined };
  await writeMeta(CUSTOMER_TRANSACTIONS_META_KEY,[...transactions,transaction]);
  await logAudit("invoice",`${input.kind==="charge"?"تسجيل مديونية عميل":"تسجيل تحصيل عميل"} «${customer.name}» — ${amountMinor/100}`); await markLocalChange(); return transaction;
}

export async function deleteCustomerTransaction(transactionId: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف حركة عميل");
  const transactions=await readMeta<CustomerTransaction>(CUSTOMER_TRANSACTIONS_META_KEY); const current=transactions.find(t=>t.id===transactionId); if(!current) return;
  if(current.invoiceId) throw new Error("لا يمكن حذف حركة مرتبطة بفاتورة مباشرة؛ عدّل أو احذف الفاتورة المرتبطة");
  await writeMeta(CUSTOMER_TRANSACTIONS_META_KEY,transactions.filter(t=>t.id!==transactionId)); await logAudit("invoice",`حذف حركة عميل`); await markLocalChange();
}
