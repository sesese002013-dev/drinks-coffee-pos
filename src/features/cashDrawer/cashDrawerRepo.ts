import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { restoreSession } from "../users/userRepo";
import { CUSTOMER_TRANSACTIONS_META_KEY } from "../customers/customersRepo";

export const CASH_DRAWER_META_KEY = "cash-drawer";
export const CASH_DRAWER_RECEIPTS_META_KEY = "cash-drawer-receipts";
export const CASH_DRAWER_LAST_RECEIPT_META_KEY = "cash-drawer-last-receipt";
export const CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY = "cash-drawer-simple-receipts";
export const CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY = "cash-drawer-simple-last-receipt";

export const DRAWER_CHANNELS = [
  { id:"cash", label:"النقدي في الدرج", shortLabel:"كاش", kind:"cash" },
  { id:"vodafone_cash", label:"فودافون كاش", shortLabel:"فودافون كاش", kind:"electronic" },
  { id:"insta_pay", label:"إنستا باي", shortLabel:"InstaPay", kind:"electronic" }
] as const;

export type DrawerChannelId = (typeof DRAWER_CHANNELS)[number]["id"];
export type DrawerMatchStatus = "matched" | "mismatch";
export type DrawerRecorded = Record<DrawerChannelId,number> & { other:number };
export type PaymentChannelId = DrawerChannelId | "other";

export interface DrawerChannelState { recordedMinor:number; }
export interface DrawerChannelSnapshot extends DrawerChannelState { id:DrawerChannelId; label:string; shortLabel:string; total?:boolean; }
export interface CashDrawerSnapshot { channels:DrawerChannelSnapshot[]; totalRecordedMinor:number; recorded:DrawerRecorded; lastReceipt:CashDrawerReceipt | null; }

export interface DrawerChannelReceipt { id:DrawerChannelId; label:string; recordedMinor:number; actualMinor:number; differenceMinor:number; matchStatus:DrawerMatchStatus; note:string; }
export interface CashDrawerReceipt { id:string; confirmedAt:number; confirmedByUserId:string; confirmedByName:string; confirmedByUsername:string; confirmedByRole:string; channels:DrawerChannelReceipt[]; totalRecordedMinor:number; totalActualMinor:number; totalDifferenceMinor:number; matchStatus:DrawerMatchStatus; notes:Partial<Record<DrawerChannelId,string>>; note:string; }

export type SimpleDrawerChannelId = "cash" | "transfers";
export interface SimpleDrawerChannelReceipt { id:SimpleDrawerChannelId; label:string; recordedMinor:number; actualMinor:number; differenceMinor:number; matchStatus:DrawerMatchStatus; }
export interface SimpleCashDrawerReceipt { id:string; confirmedAt:number; confirmedByUserId:string; confirmedByName:string; confirmedByUsername:string; confirmedByRole:string; channels:SimpleDrawerChannelReceipt[]; totalRecordedMinor:number; totalActualMinor:number; totalDifferenceMinor:number; matchStatus:DrawerMatchStatus; note:string; transfersDetail:{ vodafoneCashRecordedMinor:number; instaPayRecordedMinor:number; otherRecordedMinor:number; recordedMinor:number; } }
export interface ConfirmSimpleCashDrawerInput { cashActualMinor:number; transfersActualMinor:number; note?:string; }
export interface ConfirmCashDrawerInput { actual:Partial<Record<DrawerChannelId,number>>; notes?:Partial<Record<DrawerChannelId,string>>; note?:string; }

function parseJson<T>(value:string|undefined):T|null{if(!value)return null;try{return JSON.parse(value)as T;}catch{return null;}}
function safeMoney(value:unknown):number{return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:0;}
function emptyRecorded():DrawerRecorded{return{cash:0,vodafone_cash:0,insta_pay:0,other:0};}
function normalizeRecorded(value:unknown):DrawerRecorded{const source=value&&typeof value==="object"?value as Record<string,unknown>:{};const result=emptyRecorded();for(const channel of DRAWER_CHANNELS){const key=channel.id;const raw=source[key];result[key]=safeMoney(typeof raw==="number"?raw:isChannelState(raw)?raw.recordedMinor:source[`${key}Minor`]);}result.other=safeMoney(source.other ?? source.transfers ?? source["otherMinor"]);return result;}
function isChannelState(value:unknown):value is DrawerChannelState{return Boolean(value)&&typeof value==="object"&&"recordedMinor"in(value as object);}
function recordedFromMeta(value:string|undefined):DrawerRecorded{const parsed=parseJson<Record<string,unknown>>(value);if(!parsed)return emptyRecorded();if(parsed.recorded)return normalizeRecorded(parsed.recorded);if(parsed.channels)return normalizeRecorded(parsed.channels);return normalizeRecorded(parsed);}


function normalizePaymentToken(value:unknown):string{return typeof value==="string"||typeof value==="number"?String(value).trim().toLowerCase().replace(/[\s_\-./]+/g,""):"";}
function firstPaymentField(source:Record<string,unknown>,keys:string[]):unknown{for(const key of keys){const value=source[key];if(value!==undefined&&value!==null&&String(value).trim()!=="")return value;}return undefined;}

const CASH_PAYMENT_ALIASES=new Set([
  "cash","cashin","cashindrawer","cashdrawer","cashpayment","cashpay","cashmoney","money","cashinhand","cashreceipt",
  "نقدي","النقدي","نقد","كاش","نقديفيالدرج","النقديفيالدرج","نقديا","نقداً","نقدا","دفعنقدي","دفعنقديًا","نقدفيالدرج","كاشفيالدرج"
].map(normalizePaymentToken));
const VODAFONE_PAYMENT_ALIASES=new Set([
  "vodafone","vodafonecash","vodafonepay","vodafonemoney","vodafonecashpayment","vf","vfcash","vfcashpay","telecash",
  "فودافون","فودافونكاش","فودافونكش","فودافونكاشpay","فودافونكاشباي","فودافونكاشpayment","فودافون كاش","تحويلفودافون","تحويلفودافونكاش","فودافونكاشدفع"
].map(normalizePaymentToken));
const INSTA_PAYMENT_ALIASES=new Set([
  "instapay","insta","insta pay","instabay","instant","instanttransfer","instant pay","mobilewallet","instapaytransfer","insta_pay","instaPay",
  "إنستاباي","انستاباي","إنستا","انستا","إنستا باي","انستا باي","انستاباي","إنستا باي","انستاباى","انستاپاي","انستا باي","تحويلإنستا","تحويلانستا","إنستاباي","انستاباي"
].map(normalizePaymentToken));
const OTHER_PAYMENT_ALIASES=new Set([
  "other","transfers","transfer","transferin","electronic","digital","wallet","bank","banktransfer","bankdeposit","wire","wiretransfer","card","creditcard","debitcard","visa","mastercard","online","mobile","paymentapp","paymob","fawry","stripe",
  "غيرها","تحويل","تحويلات","التحويلات","تحويلبنكي","تحويلالكتروني","إلكتروني","الكتروني","محفظة","محفظةإلكترونية","بطاقة","بطاقةبنكية","بنك","بنكي","تحويلاتأخرى","دفعإلكتروني","دفعالكتروني","تحويلآخر","غيرالنقدي","غيرالنقدية"
].map(normalizePaymentToken));

function invoicePaymentChannel(value:unknown):PaymentChannelId{
  const source=value&&typeof value==="object"?value as Record<string,unknown>:{};
  const raw=firstPaymentField(source,["paymentChannel","paymentMethod","paymentType","payment_method","payment_type","payment","method","channel","paymentName","paymentLabel","paymentMethodName","payment_method_name","type","name","label","paymentMode","payment_mode"]);
  const token=normalizePaymentToken(raw);
  if(!token)return"cash";                  // legacy / no payment tagging: do not drop paid amounts; classify as cash, don't invent a transfer type.
  if(CASH_PAYMENT_ALIASES.has(token))return"cash";
  if(VODAFONE_PAYMENT_ALIASES.has(token))return"vodafone_cash";
  if(INSTA_PAYMENT_ALIASES.has(token))return"insta_pay";
  if(OTHER_PAYMENT_ALIASES.has(token))return"other";
  // أسماء مدفوعات إضافية غير معروفة: تُحتسب ضمن «غيرها» لا تُسقط.
  return"other";
}

function invoicePaidMinor(invoice:Record<string,unknown>):number{
  const totalMinor=safeMoney(invoice.totalMinor);
  if(invoice.paidMinor!==undefined&&invoice.paidMinor!==null)return safeMoney(invoice.paidMinor);
  if(invoice.paid!==undefined&&invoice.paid!==null)return safeMoney(invoice.paid);
  if(invoice.remainingMinor!==undefined&&invoice.remainingMinor!==null)return Math.max(0,totalMinor-safeMoney(invoice.remainingMinor));
  return totalMinor;
}

function recordedFromActualInvoices(invoices:unknown[]):DrawerRecorded{const recorded=emptyRecorded();for(const raw of invoices){if(!raw||typeof raw!=="object")continue;const invoice=raw as Record<string,unknown>;const paidMinor=invoicePaidMinor(invoice);if(paidMinor<=0)continue;const channel=invoicePaymentChannel(invoice);recorded[channel]+=paidMinor;}return recorded;}
function totalRecorded(recorded:DrawerRecorded):number{return recorded.cash+recorded.vodafone_cash+recorded.insta_pay+recorded.other;}
export async function getCashDrawerSnapshot():Promise<CashDrawerSnapshot>{
 const meta=await db.appMeta.get(CASH_DRAWER_META_KEY);const persistedRecorded=recordedFromMeta(meta?.value);
 const invoices=(await db.invoices.toArray()) as unknown[];const invoiceRecorded=recordedFromActualInvoices(invoices);
 // عمليات عميل واردة ليست مرتبطة بفاتورة مدفوعة؛ العمليات المرتبطة بفاتورة مدفوعة تُستبعد لمنع الازدواج.
 const paidInvoiceIds=new Set<string>();for(const raw of invoices){if(!raw||typeof raw!=="object")continue;const invoice=raw as Record<string,unknown>;if(typeof invoice.id==="string"&&invoicePaidMinor(invoice)>0)paidInvoiceIds.add(invoice.id);}
 const customerTransactionsRow=await db.appMeta.get(CUSTOMER_TRANSACTIONS_META_KEY);const customerTransactions=parseJson<Record<string,unknown>[]>(customerTransactionsRow?.value)??[];
 for(const transaction of customerTransactions){if(transaction.kind!=="payment")continue;const amountMinor=safeMoney(transaction.amountMinor);if(amountMinor<=0)continue;const invoiceId=typeof transaction.invoiceId==="string"?transaction.invoiceId:"";if(invoiceId&&paidInvoiceIds.has(invoiceId))continue;const channel=invoicePaymentChannel(transaction);invoiceRecorded[channel]+=amountMinor;}
 const recorded=totalRecorded(invoiceRecorded)>0 ? invoiceRecorded : persistedRecorded;
 const lastReceiptRow=await db.appMeta.get(CASH_DRAWER_LAST_RECEIPT_META_KEY);const lastReceipt=parseJson<CashDrawerReceipt>(lastReceiptRow?.value);const channels=DRAWER_CHANNELS.map(channel=>({id:channel.id,label:channel.label,shortLabel:channel.shortLabel,recordedMinor:recorded[channel.id]}));const totalRecordedMinor=totalRecorded(recorded);return{channels,totalRecordedMinor,recorded,lastReceipt};}

function validateActual(value:number|undefined,label:string):number{if(value===undefined)return 0;if(!Number.isSafeInteger(value)||value<0)throw new Error(`${label}: القيمة الفعلية يجب أن تكون عددًا صحيحًا غير سالب`);return value;}

export async function confirmCashDrawerReceipt(input:ConfirmCashDrawerInput):Promise<CashDrawerReceipt>{
 const session=await restoreSession();if(!session)throw new Error("يجب تسجيل الدخول لتأكيد استلام الدرج");
 const confirmedAt=Date.now();const note=(input.note??"").trim().slice(0,500);const incomingNotes=input.notes??{};
 const receipt=await db.transaction("rw",db.appMeta,db.auditLog,async()=>{
   const meta=await db.appMeta.get(CASH_DRAWER_META_KEY);const recorded=recordedFromMeta(meta?.value);const existing=await db.appMeta.get(CASH_DRAWER_RECEIPTS_META_KEY);const receipts=parseJson<CashDrawerReceipt[]>(existing?.value)??[];
   const channels:DrawerChannelReceipt[]=DRAWER_CHANNELS.map(channel=>{const recordedMinor=recorded[channel.id];const actualMinor=validateActual(input.actual[channel.id],channel.label);const differenceMinor=actualMinor-recordedMinor;const note=(incomingNotes[channel.id]??"").trim().slice(0,300);return{id:channel.id,label:channel.label,recordedMinor,actualMinor,differenceMinor,matchStatus:differenceMinor===0?"matched":"mismatch",note};});
   const totalRecordedMinor=channels.reduce((sum,channel)=>sum+channel.recordedMinor,0);const totalActualMinor=channels.reduce((sum,channel)=>sum+channel.actualMinor,0);const totalDifferenceMinor=totalActualMinor-totalRecordedMinor;const matchStatus:DrawerMatchStatus=channels.every(channel=>channel.differenceMinor===0)?"matched":"mismatch";
   const receipt:CashDrawerReceipt={id:randomId(),confirmedAt,confirmedByUserId:session.id,confirmedByName:session.name,confirmedByUsername:session.username,confirmedByRole:session.role,channels,totalRecordedMinor,totalActualMinor,totalDifferenceMinor,matchStatus,notes:incomingNotes,note};
   // لا نعيد ضبط المسجل؛ نضيف إيصال استلام + تحقق دون الإخلال بأي بيانات قائمة.
   await db.appMeta.put({id:CASH_DRAWER_RECEIPTS_META_KEY,value:JSON.stringify([...receipts,receipt])});await db.appMeta.put({id:CASH_DRAWER_LAST_RECEIPT_META_KEY,value:JSON.stringify(receipt)});
   const diffText=matchStatus==="matched"?"مطابق":`فرق ${totalDifferenceMinor/100}`;const channelsText=channels.map(channel=>`${channel.label} ${channel.actualMinor/100}${channel.differenceMinor===0?"":" (فرق "+(channel.differenceMinor/100)+")"}`).join(" · ");
   await logAudit("invoice",`تأكيد استلام الدرج بواسطة ${session.name}: ${matchStatus==="matched"?"مطابقة":"اختلاف"} — ${diffText}. ${channelsText}. ${note?`ملاحظات: ${note}`:""}`);return receipt;
 });await markLocalChange();return receipt;
}

function validateSimpleMoney(value:number,label:string):number{if(!Number.isSafeInteger(value)||value<0)throw new Error(label+": القيمة الفعلية يجب أن تكون عددًا صحيحًا غير سالب");return value;}

export async function confirmCashDrawerReceiptSimple(input:ConfirmSimpleCashDrawerInput):Promise<SimpleCashDrawerReceipt>{
 const session=await restoreSession();if(!session)throw new Error("يجب تسجيل الدخول لتأكيد استلام الدرج");const cashActualMinor=validateSimpleMoney(input.cashActualMinor,"النقدي في الدرج");const transfersActualMinor=validateSimpleMoney(input.transfersActualMinor,"التحويلات");const note=(input.note??"").trim().slice(0,500);const confirmedAt=Date.now();
 const receipt=await db.transaction("rw",db.appMeta,db.auditLog,async()=>{
   const meta=await db.appMeta.get(CASH_DRAWER_META_KEY);const recorded=recordedFromMeta(meta?.value);const cashRecordedMinor=recorded.cash;const vodafoneCashRecordedMinor=recorded.vodafone_cash;const instaPayRecordedMinor=recorded.insta_pay;const otherRecordedMinor=recorded.other;const transfersRecordedMinor=vodafoneCashRecordedMinor+instaPayRecordedMinor+otherRecordedMinor;
   const cashDifferenceMinor=cashActualMinor-cashRecordedMinor;const transfersDifferenceMinor=transfersActualMinor-transfersRecordedMinor;const matchStatusFor=(difference:number):DrawerMatchStatus=>difference===0?"matched":"mismatch";
   const channels:SimpleDrawerChannelReceipt[]=[{id:"cash",label:"النقدي في الدرج",recordedMinor:cashRecordedMinor,actualMinor:cashActualMinor,differenceMinor:cashDifferenceMinor,matchStatus:matchStatusFor(cashDifferenceMinor)},{id:"transfers",label:"التحويلات",recordedMinor:transfersRecordedMinor,actualMinor:transfersActualMinor,differenceMinor:transfersDifferenceMinor,matchStatus:matchStatusFor(transfersDifferenceMinor)}];
   const totalRecordedMinor=cashRecordedMinor+transfersRecordedMinor;const totalActualMinor=cashActualMinor+transfersActualMinor;const totalDifferenceMinor=totalActualMinor-totalRecordedMinor;const matchStatus:DrawerMatchStatus=cashDifferenceMinor===0&&transfersDifferenceMinor===0?"matched":"mismatch";
   const receipt:SimpleCashDrawerReceipt={id:randomId(),confirmedAt,confirmedByUserId:session.id,confirmedByName:session.name,confirmedByUsername:session.username,confirmedByRole:session.role,channels,totalRecordedMinor,totalActualMinor,totalDifferenceMinor,matchStatus,note,transfersDetail:{vodafoneCashRecordedMinor,instaPayRecordedMinor,otherRecordedMinor,recordedMinor:transfersRecordedMinor}};
   const existing=await db.appMeta.get(CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY);const receipts=parseJson<SimpleCashDrawerReceipt[]>(existing?.value)??[];await db.appMeta.put({id:CASH_DRAWER_SIMPLE_RECEIPTS_META_KEY,value:JSON.stringify([...receipts,receipt])});await db.appMeta.put({id:CASH_DRAWER_SIMPLE_LAST_RECEIPT_META_KEY,value:JSON.stringify(receipt)});await db.appMeta.put({id:CASH_DRAWER_LAST_RECEIPT_META_KEY,value:JSON.stringify(receipt)}); // إشارة آخر استلام للمستخدمين، لا إخلال بالسجل التفصيلي السابق.
   const matchLabel=matchStatus==="matched"?"مطابق":"اختلاف";await logAudit("invoice",`تأكيد استلام الدرج بواسطة ${session.name}: ${matchLabel} — النقدي ${cashActualMinor/100}${cashDifferenceMinor===0?"":" (فرق "+(cashDifferenceMinor/100)+")"} · التحويلات ${transfersActualMinor/100}${transfersDifferenceMinor===0?"":" (فرق "+(transfersDifferenceMinor/100)+")"}. الإجمالي ${totalActualMinor/100} · الفرق ${totalDifferenceMinor/100}. ${note?`ملاحظات: ${note}`:""}`);return receipt;
 });await markLocalChange();return receipt;
}

export interface DrawerReconciliationRow { invoiceId:string; invoiceNumber?:number; customerName?:string; totalMinor:number; paidMinor:number; remainingMinor:number; paymentChannel:PaymentChannelId; differenceVsPaidMinor:number; }
export interface DrawerReconciliation { invoiceCount:number; invoiceTotalMinor:number; invoicePaidMinor:number; invoiceRemainingMinor:number; drawerRecordedMinor:number; standaloneRecordedMinor:number; invoiceTotalMinusDrawerMinor:number; invoicePaidMinusDrawerMinor:number; invoiceTotalMinusPaidMinusRemainingMinor:number; unexplainedDifferenceMinor:number; zeroPaidInvoices:DrawerReconciliationRow[]; invoiceRows:DrawerReconciliationRow[]; }

function invoiceReconciliationRow(raw:unknown):DrawerReconciliationRow{const invoice=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};const totalMinor=safeMoney(invoice.totalMinor);const paidMinor=invoicePaidMinor(invoice);const remainingMinor=invoice.remainingMinor!==undefined&&invoice.remainingMinor!==null?safeMoney(invoice.remainingMinor):Math.max(0,totalMinor-paidMinor);return{invoiceId:typeof invoice.id==="string"?invoice.id:"",invoiceNumber:typeof invoice.number==="number"?invoice.number:undefined,customerName:typeof invoice.customerName==="string"?invoice.customerName:undefined,totalMinor,paidMinor,remainingMinor,paymentChannel:invoicePaymentChannel(invoice),differenceVsPaidMinor:totalMinor-paidMinor};}

export async function getDrawerReconciliation():Promise<DrawerReconciliation>{const invoices=(await db.invoices.toArray()) as unknown[];const invoiceRows=invoices.map(invoiceReconciliationRow);const snapshot=await getCashDrawerSnapshot();const invoiceTotalMinor=invoiceRows.reduce((sum,row)=>sum+row.totalMinor,0);const invoicePaidMinor=invoiceRows.reduce((sum,row)=>sum+row.paidMinor,0);const invoiceRemainingMinor=invoiceRows.reduce((sum,row)=>sum+row.remainingMinor,0);const invoiceRecordedMinor=totalRecorded(recordedFromActualInvoices(invoices));const drawerRecordedMinor=snapshot.totalRecordedMinor;const standaloneRecordedMinor=Math.max(0,drawerRecordedMinor-invoiceRecordedMinor);return{invoiceCount:invoiceRows.length,invoiceTotalMinor,invoicePaidMinor,invoiceRemainingMinor,drawerRecordedMinor,standaloneRecordedMinor,invoiceTotalMinusDrawerMinor:invoiceTotalMinor-drawerRecordedMinor,invoicePaidMinusDrawerMinor:invoicePaidMinor-drawerRecordedMinor,invoiceTotalMinusPaidMinusRemainingMinor:invoiceTotalMinor-invoicePaidMinor-invoiceRemainingMinor,unexplainedDifferenceMinor:invoiceTotalMinusDrawerSafe(invoiceTotalMinor-drawerRecordedMinor,invoiceRemainingMinor,standaloneRecordedMinor),zeroPaidInvoices:invoiceRows.filter(row=>row.paidMinor<=0),invoiceRows};}function invoiceTotalMinusDrawerSafe(invoiceTotalMinusDrawer:number,invoiceRemainingMinor:number,standaloneRecordedMinor:number):number{return invoiceTotalMinusDrawer-invoiceRemainingMinor+standaloneRecordedMinor;}
