import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { requireDeletePermission } from "../users/deleteAuthorization";

export const SUPPLIERS_META_KEY="suppliers-ledger-suppliers";
export const SUPPLIER_TRANSACTIONS_META_KEY="suppliers-ledger-transactions";

export interface Supplier { id:string; name:string; phone:string; address:string; note:string; createdAt:number; updatedAt:number; }
export type SupplierTransactionKind="charge"|"payment";
export interface SupplierTransaction { id:string; supplierId:string; kind:SupplierTransactionKind; amountMinor:number; createdAt:number; note:string; invoiceId?:string; createdByName?:string; }
export interface SupplierAccount extends Supplier { chargesMinor:number; paymentsMinor:number; balanceMinor:number; transactions:SupplierTransaction[]; }
export interface SupplierTransactionInput { supplierId:string; kind:SupplierTransactionKind; amountMinor:number; note?:string; invoiceId?:string; createdByName?:string; }

function parseRows<T>(value:string|undefined):T[]{if(!value)return[];try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed as T[]:[];}catch{return[];}}
async function readMeta<T>(key:string):Promise<T[]>{const row=await db.appMeta.get(key);return parseRows<T>(row?.value);}
async function writeMeta<T>(key:string,value:T[]):Promise<void>{await db.appMeta.put({id:key,value:JSON.stringify(value)});}
function cleanName(value:unknown):string{return typeof value==="string"?value.trim().replace(/\s+/g," "):"";}
function cleanOptional(value:unknown):string{return typeof value==="string"?value.trim():"";}
function assertMoney(value:number):number{if(!Number.isSafeInteger(value)||value<=0)throw new Error("المبلغ يجب أن يكون عددًا صحيحًا موجبًا");return value;}

export async function loadSuppliers():Promise<Supplier[]>{return (await readMeta<Supplier>(SUPPLIERS_META_KEY)).sort((a,b)=>a.name.localeCompare(b.name,"ar"));}
export async function loadSupplierTransactions():Promise<SupplierTransaction[]>{return readMeta<SupplierTransaction>(SUPPLIER_TRANSACTIONS_META_KEY);}
export function balanceForSupplier(supplierId:string,transactions:SupplierTransaction[]):{chargesMinor:number;paymentsMinor:number;balanceMinor:number}{let chargesMinor=0,paymentsMinor=0;for(const t of transactions){if(t.supplierId!==supplierId)continue;if(t.kind==="charge")chargesMinor+=t.amountMinor;else if(t.kind==="payment")paymentsMinor+=t.amountMinor;}return{chargesMinor,paymentsMinor,balanceMinor:chargesMinor-paymentsMinor};}
export async function loadSupplierAccounts():Promise<SupplierAccount[]>{const suppliers=await loadSuppliers();const transactions=await loadSupplierTransactions();return suppliers.map(s=>({...s,...balanceForSupplier(s.id,transactions),transactions:transactions.filter(t=>t.supplierId===s.id).sort((a,b)=>b.createdAt-a.createdAt)}));}

export async function saveSupplier(input:{id?:string;name:string;phone?:string;address?:string;note?:string}):Promise<Supplier>{
 const name=cleanName(input.name);if(!name)throw new Error("اسم المورد مطلوب");if(name.length>120)throw new Error("اسم المورد أطول من الحد المسموح");const suppliers=await readMeta<Supplier>(SUPPLIERS_META_KEY);const id=input.id??randomId();const current=suppliers.find(s=>s.id===id);const now=Date.now();const next:Supplier={id,name,phone:cleanOptional(input.phone).slice(0,50),address:cleanOptional(input.address).slice(0,300),note:cleanOptional(input.note).slice(0,300),createdAt:current?.createdAt??now,updatedAt:now};await writeMeta(SUPPLIERS_META_KEY,current?suppliers.map(s=>s.id===id?next:s):[...suppliers,next]);await logAudit("invoice",`${current?"عدّل":"أضاف"} مورد «${name}»`);await markLocalChange();return next;
}

export async function deleteSupplier(id:string,adminPin?:string):Promise<void>{await requireDeletePermission(adminPin,"حذف مورد");const suppliers=await readMeta<Supplier>(SUPPLIERS_META_KEY);const current=suppliers.find(s=>s.id===id);if(!current)return;const transactions=await readMeta<SupplierTransaction>(SUPPLIER_TRANSACTIONS_META_KEY);if(transactions.some(t=>t.supplierId===id))throw new Error("لا يمكن حذف مورد لديه مستحقات أو مدفوعات مسجلة");await writeMeta(SUPPLIERS_META_KEY,suppliers.filter(s=>s.id!==id));await logAudit("invoice",`حذف مورد «${current.name}»`);await markLocalChange();}

export async function recordSupplierTransaction(input:SupplierTransactionInput):Promise<SupplierTransaction>{if(input.kind!=="charge"&&input.kind!=="payment")throw new Error("نوع العملية غير صالح");const amountMinor=assertMoney(input.amountMinor);const suppliers=await readMeta<Supplier>(SUPPLIERS_META_KEY);const supplier=suppliers.find(s=>s.id===input.supplierId);if(!supplier)throw new Error("المورد غير موجود");const transactions=await readMeta<SupplierTransaction>(SUPPLIER_TRANSACTIONS_META_KEY);const transaction:SupplierTransaction={id:randomId(),supplierId:supplier.id,kind:input.kind,amountMinor,createdAt:Date.now(),note:cleanOptional(input.note).slice(0,300),invoiceId:input.invoiceId||undefined,createdByName:input.createdByName||undefined};await writeMeta(SUPPLIER_TRANSACTIONS_META_KEY,[...transactions,transaction]);await logAudit("invoice",`${input.kind==="charge"?"تسجيل مستحقات مورد":"تسجيل دفعة مورد"} «${supplier.name}» — ${amountMinor/100}`);await markLocalChange();return transaction;}

export async function deleteSupplierTransaction(transactionId:string,adminPin?:string):Promise<void>{await requireDeletePermission(adminPin,"حذف حركة مورد");const transactions=await readMeta<SupplierTransaction>(SUPPLIER_TRANSACTIONS_META_KEY);const current=transactions.find(t=>t.id===transactionId);if(!current)return;if(current.invoiceId)throw new Error("لا يمكن حذف حركة مرتبطة بفاتورة مباشرة");await writeMeta(SUPPLIER_TRANSACTIONS_META_KEY,transactions.filter(t=>t.id!==transactionId));await logAudit("invoice",`حذف حركة مورد`);await markLocalChange();}
