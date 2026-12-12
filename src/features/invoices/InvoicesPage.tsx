import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "../../lib/money";
import AdminDeleteDialog from "../../components/AdminDeleteDialog";
import type { StoreSettings } from "../settings/storeSettings";
import { deleteInvoice, loadInvoices } from "./invoiceRepo";
import { Receipt } from "./Receipt";
import { formatInvoiceNumber, invoiceMoney, type Invoice } from "./types";
import InvoiceEditDialog from "./InvoiceEditDialog";

const INVOICES_PAGE_SIZE = 15;

function formatDate(timestamp:number):string {
  return new Intl.DateTimeFormat("ar-u-nu-latn",{dateStyle:"short",timeStyle:"short"}).format(new Date(timestamp));
}

export default function InvoicesPage({settings,showTotals=true,isManager=false}:{settings:StoreSettings;showTotals?:boolean;isManager?:boolean}){
  const [invoices,setInvoices]=useState<Invoice[]>([]);
  const [page,setPage]=useState(1);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [selected,setSelected]=useState<Invoice | null>(null);
  const [editing,setEditing]=useState<Invoice | null>(null);
  const [deleteCandidate,setDeleteCandidate]=useState<Invoice | null>(null);
  const [busyDelete,setBusyDelete]=useState(false);

  const reload=useCallback(async()=>{try{setInvoices(await loadInvoices());setError("");}catch(caught){setError(caught instanceof Error?caught.message:"تعذر تحميل الفواتير");}finally{setLoading(false);}},[]);
  useEffect(()=>{void reload();},[reload]);
  useEffect(()=>{const close=()=>{setSelected(null);setEditing(null);setDeleteCandidate(null);};window.addEventListener("cafe-close-modals",close);return()=>window.removeEventListener("cafe-close-modals",close);},[]);

  const totalSales=invoices.reduce((sum,invoice)=>sum+invoiceMoney(invoice).totalMinor,0);
  const totalPaid=invoices.reduce((sum,invoice)=>sum+invoiceMoney(invoice).paidMinor,0);
  const totalRemaining=totalSales-totalPaid;
  const totalPages=Math.max(1,Math.ceil(invoices.length/INVOICES_PAGE_SIZE));
  const currentPage=Math.min(page,totalPages);
  const paginatedInvoices=invoices.slice((currentPage-1)*INVOICES_PAGE_SIZE,currentPage*INVOICES_PAGE_SIZE);
  const pageNumbers=Array.from({length:totalPages},(_,index)=>index+1);

  async function confirmDelete(adminPin?:string){
    if(!deleteCandidate||busyDelete)return;
    setBusyDelete(true);setError("");setMessage("");
    try{await deleteInvoice(deleteCandidate.id,adminPin);await reload();setMessage(`تم حذف فاتورة رقم ${deleteCandidate.number} وإعادة الخصم المخزني والذمم المرتبطة.`);setDeleteCandidate(null);}
    catch(caught){setError(caught instanceof Error?caught.message:"تعذر حذف الفاتورة");}finally{setBusyDelete(false);}
  }

  return <section className="catalog-page" aria-labelledby="invoices-title">
    <div className="page-heading"><span className="role-badge">{isManager?"للمدير":"الفواتير"}</span><h2 id="invoices-title">الفواتير</h2><p>كل فاتورة محفوظة مع أصنافها وخصم المخزون. يمكن الطباعة{isManager?"، التعديل أو الحذف للمدير فقط":""}.</p></div>
    <div className="inventory-summary"><span><strong>{invoices.length}</strong> فاتورة</span>{showTotals&&<><span><strong>{formatMoney(totalSales,settings.currency)}</strong> إجمالي الفواتير</span><span className="invoice-collected"><strong>{formatMoney(totalPaid,settings.currency)}</strong> محصّل فعلي</span><span className={totalRemaining>0?"invoice-outstanding warn":"invoice-outstanding"}><strong>{formatMoney(totalRemaining,settings.currency)}</strong> باقٍ على العملاء</span></>}</div>
    {error&&<p className="form-error" role="alert">{error}</p>}{message&&<p className="form-success" role="status">{message}</p>}

    {loading ? <p className="catalog-empty">جارٍ تحميل الفواتير...</p> : invoices.length===0 ? <div className="catalog-empty"><strong>لا توجد فواتير بعد</strong><span>أضف أصنافًا من شاشة البيع واضغط «حفظ الفاتورة».</span></div> : <>
      <ul className="catalog-list">{paginatedInvoices.map((invoice)=>{const money=invoiceMoney(invoice);return <li className="catalog-row" key={invoice.id}>
        <div className="catalog-row-main"><strong>فاتورة {formatInvoiceNumber(invoice.number)}</strong><span className="catalog-meta"><span className="catalog-chip">{formatDate(invoice.createdAt)}</span><strong>{formatMoney(money.totalMinor,invoice.currency)}</strong></span><span className="catalog-sub">{invoice.customerName} · {invoice.lines.length} صنف{invoice.createdByName?` · بواسطة ${invoice.createdByName}`:""}</span>
          <span className="invoice-money-breakdown">
            <span>الإجمالي <strong>{formatMoney(money.totalMinor,invoice.currency)}</strong></span>
            <span>المدفوع <strong>{formatMoney(money.paidMinor,invoice.currency)}</strong></span>
            <span className={money.remainingMinor>0?"invoice-money-remaining due":"invoice-money-remaining"}>الباقي <strong>{formatMoney(money.remainingMinor,invoice.currency)}</strong></span>
          </span>
        </div>
        <div className="catalog-row-actions">
          <button type="button" className="secondary-button invoice-view-print-button" onClick={()=>setSelected(invoice)}>عرض وطباعة</button>
          {isManager&&<><button type="button" className="secondary-button invoice-edit-button" onClick={()=>setEditing(invoice)}>تعديل فاتورة</button><button type="button" className="danger-button invoice-delete-button" onClick={()=>setDeleteCandidate(invoice)}>حذف فاتورة</button></>}
        </div>
      </li>})}</ul>
      {totalPages>1&&<nav className="invoice-pagination" aria-label="صفحات الفواتير">
        <button type="button" className="secondary-button invoice-page-button" onClick={()=>setPage(Math.max(1,currentPage-1))} disabled={currentPage===1}>السابق</button>
        <div className="invoice-page-numbers">{pageNumbers.map((pageNumber)=><button type="button" key={pageNumber} className={pageNumber===currentPage?"invoice-page-number active":"invoice-page-number"} aria-current={pageNumber===currentPage?"page":undefined} aria-label={`صفحة ${pageNumber}`} onClick={()=>setPage(pageNumber)}>{pageNumber}</button>)}</div>
        <button type="button" className="secondary-button invoice-page-button" onClick={()=>setPage(Math.min(totalPages,currentPage+1))} disabled={currentPage===totalPages}>التالي</button>
        <span className="invoice-page-status">صفحة {currentPage} من {totalPages} · {invoices.length} فاتورة</span>
      </nav>}
    </>}

    {selected&&<Receipt invoice={selected} settings={settings} title={`فاتورة ${formatInvoiceNumber(selected.number)}`} onClose={()=>setSelected(null)}/>}
    {editing&&<InvoiceEditDialog invoice={editing} onClose={()=>setEditing(null)} onSaved={async()=>{await reload();setMessage("تم تعديل الفاتورة وإعادة ضبط المخزون والذمم.");}}/>}
    {deleteCandidate&&<AdminDeleteDialog title={`تأكيد حذف فاتورة رقم ${deleteCandidate.number}`} description={`العميل: ${deleteCandidate.customerName}`} confirmLabel="تأكيد الحذف" onCancel={()=>setDeleteCandidate(null)} disabled={busyDelete} onConfirm={(adminPin)=>void confirmDelete(adminPin)}/>}
  </section>;
}