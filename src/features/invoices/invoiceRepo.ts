import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { coffeePriceMinor, formatMoney } from "../../lib/money";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { restoreSession } from "../users/userRepo";
import { requireDeletePermission } from "../users/deleteAuthorization";
import { CUSTOMER_TRANSACTIONS_META_KEY, CUSTOMERS_META_KEY } from "../customers/customersRepo";
import { SUPPLIER_TRANSACTIONS_META_KEY } from "../suppliers/suppliersRepo";
import { calculateCartTotal } from "../sales/cart";
import type { CartLine } from "../sales/types";
import { formatInvoiceNumber, type Invoice, type InvoiceComponent, type InvoiceLine } from "./types";

const INVOICE_COUNTER_KEY = "invoice-counter";

export interface SaveInvoiceInput {
  id: string;
  customerId: string;
  customerName: string;
  currency: string;
  createdBy?: { id: string; name: string };
  lines: CartLine[];
  /** المدفوع؛ الافتراضي إجمالي الفاتورة. */
  paidMinor?: number;
  /** وسيلة الدفع الاختيارية. */
  paymentChannel?: string;
}

function collectRequirements(lines: CartLine[]): Map<string, number> {
  const needs = new Map<string, number>();
  for (const line of lines) {
    if (line.kind === "drink") {
      for (const component of line.requiredComponents) {
        needs.set(
          component.inventoryItemId,
          (needs.get(component.inventoryItemId) ?? 0) + component.quantity
        );
      }
    } else {
      needs.set(
        line.inventoryItemId,
        (needs.get(line.inventoryItemId) ?? 0) + line.weightGrams
      );
    }
  }
  return needs;
}


type InvoiceRequirements = Map<string, number>;

function invoiceRequirements(lines: InvoiceLine[]): InvoiceRequirements {
  const needs: InvoiceRequirements = new Map();
  for (const line of lines) {
    for (const component of line.components ?? []) {
      needs.set(component.inventoryItemId, (needs.get(component.inventoryItemId) ?? 0) + component.quantity);
    }
  }
  return needs;
}

function validateEditedInvoiceLine(line: InvoiceLine): void {
  if (!line || (line.kind !== "drink" && line.kind !== "coffee_weight")) throw new Error("نوع بند الفاتورة غير صالح");
  if (typeof line.name !== "string" || !line.name.trim()) throw new Error("اسم بند الفاتورة مطلوب");
  if (!Number.isSafeInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) throw new Error("سعر بند الفاتورة غير صالح");
  if (!Array.isArray(line.components)) throw new Error("مكونات بند الفاتورة غير صالحة");
  for (const component of line.components) {
    if (!component.inventoryItemId || !component.name) throw new Error("مكون المخزون في الفاتورة غير صالح");
    if (!Number.isSafeInteger(component.quantity) || component.quantity <= 0) throw new Error("كمية مكون الفاتورة غير صالحة");
    if (!component.unit) throw new Error("وحدة مكون الفاتورة مطلوبة");
  }

  if (line.kind === "drink") {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error("كمية المشروب غير صالحة");
    if (!Number.isSafeInteger(line.totalMinor) || line.totalMinor !== line.unitPriceMinor * line.quantity) throw new Error("إجمالي بند المشروب غير صحيح");
  } else {
    if (!Number.isSafeInteger(line.weightGrams) || line.weightGrams <= 0) throw new Error("وزن البن غير صالح");
    if (!Number.isSafeInteger(line.totalMinor) || line.totalMinor !== coffeePriceMinor(line.unitPriceMinor, line.weightGrams)) throw new Error("إجمالي بند البن غير صحيح");
    if (line.components.length !== 1 || line.components[0].quantity !== line.weightGrams) throw new Error("مكون البن لا يطابق الوزن");
  }
}

function validateEditedInvoiceLines(lines: InvoiceLine[]): void {
  if (!Array.isArray(lines) || lines.length === 0) throw new Error("يجب أن تحتوي الفاتورة بندًا واحدًا على الأقل");
  for (const line of lines) validateEditedInvoiceLine(line);
}

async function restoreInvoiceStock(lines: InvoiceLine[]): Promise<void> {
  for (const [inventoryItemId, required] of invoiceRequirements(lines)) {
    const item = await db.inventoryItems.get(inventoryItemId);
    if (!item) throw new Error("أحد مكونات الفاتورة لم يعد موجودًا في المخزون؛ تم التراجع");
    await db.inventoryItems.update(inventoryItemId, { stockQuantity: item.stockQuantity + required, updatedAt: Date.now() });
  }
}

async function deductInvoiceStock(lines: InvoiceLine[]): Promise<void> {
  for (const [inventoryItemId, required] of invoiceRequirements(lines)) {
    const item = await db.inventoryItems.get(inventoryItemId);
    if (!item) throw new Error("أحد مكونات الفاتورة لم يعد موجودًا في المخزون؛ تم التراجع");
    if (item.stockQuantity < required) throw new Error(`المخزون لا يكفي: ${item.name} — المطلوب ${required} والمتاح ${item.stockQuantity}; تم التراجع`);
    await db.inventoryItems.update(inventoryItemId, { stockQuantity: item.stockQuantity - required, updatedAt: Date.now() });
  }
}

async function requireManager(action: string): Promise<void> {
  const session = await restoreSession();
  if (!session || session.role !== "manager") throw new Error(`${action}: صلاحية الأدمن / المدير فقط`);
}

interface LedgerTransactionRow {
  id: string;
  invoiceId?: string;
  kind?: string;
  amountMinor?: number;
  [key: string]: unknown;
}

function parseRows<T>(value: string | undefined): T[] { if (!value) return []; try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed as T[] : []; } catch { return []; } }

async function reverseInvoiceLinkedLedger(
  metaKey: string,
  idField: "customerId" | "supplierId",
  invoiceId: string,
  mode: "delete" | "update",
  originalInvoice?: Invoice,
  updatedInvoice?: Invoice
): Promise<void> {
  const metaRow = await db.appMeta.get(metaKey);
  const rows = parseRows<LedgerTransactionRow>(metaRow?.value);
  const linked = rows.filter((row) => row.invoiceId === invoiceId);
  if (linked.length === 0) return;
  const retained = rows.filter((row) => row.invoiceId !== invoiceId);
  let reapply: LedgerTransactionRow[] = [];

  if (mode === "update") {
    reapply = linked.map((row) => ({ ...row }));
    const invoiceCharge = reapply.find((row) => row.kind === "charge");
    if (invoiceCharge) {
      invoiceCharge.amountMinor = updatedInvoice?.totalMinor ?? invoiceCharge.amountMinor;
      if (idField === "customerId") invoiceCharge.customerId = updatedInvoice?.customerId ?? invoiceCharge.customerId;
      invoiceCharge[idField] = invoiceCharge[idField] ?? (idField === "customerId" ? originalInvoice?.customerId : undefined);
    }
    // الدفعة التي أنشأتها فاتورة POS تُعاد بالمبلغ المدفوع الجديد؛ الصفر يحذفها.
    const invoicePaymentIndex = reapply.findIndex((row) => row.kind === "payment" && row.source === "invoice-pos");
    if (invoicePaymentIndex >= 0) {
      if (updatedInvoice?.paidMinor === 0) reapply.splice(invoicePaymentIndex,1);
      else {
        const invoicePayment = reapply[invoicePaymentIndex];
        if (updatedInvoice?.paidMinor !== undefined) invoicePayment.amountMinor = updatedInvoice.paidMinor;
        if (idField === "customerId" && updatedInvoice?.customerId) invoicePayment.customerId = updatedInvoice.customerId;
      }
    }
  }

  await db.appMeta.put({ id: metaKey, value: JSON.stringify([...retained, ...reapply]) });
}

export async function reverseInvoiceLinkedCustomerAndSupplier(invoiceId: string, mode: "delete" | "update", originalInvoice?: Invoice, updatedInvoice?: Invoice): Promise<void> {
  await reverseInvoiceLinkedLedger(CUSTOMER_TRANSACTIONS_META_KEY, "customerId", invoiceId, mode, originalInvoice, updatedInvoice);
  await reverseInvoiceLinkedLedger(SUPPLIER_TRANSACTIONS_META_KEY, "supplierId", invoiceId, mode, originalInvoice, updatedInvoice);
}

export interface UpdateInvoiceInput {
  customerId?: string;
  customerName?: string;
  lines: InvoiceLine[];
  paidMinor?: number;
}

export async function saveInvoice(input: SaveInvoiceInput): Promise<Invoice> {
  if (input.lines.length === 0) throw new Error("أضف صنفًا واحدًا على الأقل قبل حفظ الفاتورة");
  if (!input.id) throw new Error("معرّف الفاتورة مطلوب");

  const result = await db.transaction(
    "rw",
    db.invoices,
    db.inventoryItems,
    db.appMeta,
    async (): Promise<{ invoice: Invoice; created: boolean }> => {
      const existing = await db.invoices.get(input.id);
      if (existing) return { invoice: existing, created: false };

      const needs = collectRequirements(input.lines);

      const items = new Map<string, { id: string; name: string; baseUnit: string; stockQuantity: number }>();
      for (const [inventoryItemId, required] of needs) {
        const item = await db.inventoryItems.get(inventoryItemId);
        if (!item) {
          throw new Error("أحد مكونات الفاتورة لم يعد موجودًا في المخزون");
        }
        if (item.stockQuantity < required) {
          throw new Error(
            `المخزون لا يكفي: ${item.name} — المطلوب ${required} والمتاح ${item.stockQuantity}`
          );
        }
        items.set(inventoryItemId, item);
      }

      const resolvedComponents = (line: CartLine): InvoiceComponent[] => {
        if (line.kind === "drink") {
          return line.requiredComponents.map((component) => {
            const item = items.get(component.inventoryItemId);
            return {
              inventoryItemId: component.inventoryItemId,
              name: item?.name ?? component.name,
              quantity: component.quantity,
              unit: item?.baseUnit ?? component.unit
            };
          });
        }
        const item = items.get(line.inventoryItemId);
        return [{
          inventoryItemId: line.inventoryItemId,
          name: item?.name ?? line.name,
          quantity: line.weightGrams,
          unit: item?.baseUnit ?? "g"
        }];
      };

      const lines: InvoiceLine[] = input.lines.map((line) => ({
        kind: line.kind,
        name: line.name,
        quantity: line.kind === "drink" ? line.quantity : 0,
        weightGrams: line.kind === "coffee_weight" ? line.weightGrams : 0,
        unitPriceMinor: line.kind === "drink" ? line.unitPriceMinor : line.pricePerKiloMinor,
        totalMinor: line.totalMinor,
        components: resolvedComponents(line)
      }));

      for (const [inventoryItemId, required] of needs) {
        const item = items.get(inventoryItemId);
        if (!item) continue;
        await db.inventoryItems.update(inventoryItemId, {
          stockQuantity: item.stockQuantity - required,
          updatedAt: Date.now()
        });
      }

      const counter = await db.appMeta.get(INVOICE_COUNTER_KEY);
      const nextNumber = Number(counter?.value ?? "0") + 1;
      if (!Number.isSafeInteger(nextNumber) || nextNumber <= 0) {
        throw new Error("تعذر توليد رقم الفاتورة");
      }

      const totalMinor = calculateCartTotal(input.lines);
      const paidMinor = input.paidMinor ?? totalMinor;
      if (!Number.isSafeInteger(paidMinor) || paidMinor < 0) throw new Error("المبلغ المدفوع غير صالح");
      if (paidMinor > totalMinor) throw new Error("المدفوع لا يمكن أن يزيد عن الإجمالي");
      const remainingMinor = totalMinor - paidMinor;
      const createdAt = Date.now();
      const invoice: Invoice = {
        id: input.id,
        number: nextNumber,
        createdAt,
        customerId: input.customerId,
        customerName: input.customerName,
        currency: input.currency,
        createdByUserId: input.createdBy?.id,
        createdByName: input.createdBy?.name,
        lines,
        totalMinor,
        paidMinor,
        remainingMinor,
        paymentChannel: input.paymentChannel ?? "cash"
      };

      await db.invoices.put(invoice);
      await db.appMeta.put({ id: INVOICE_COUNTER_KEY, value: String(nextNumber) });

      // العميل المسجل: فاتورة (مديونية) + مدفوع. الباقي الموجب هو الذمة المتبقية.
      const customersRow = await db.appMeta.get(CUSTOMERS_META_KEY);
      const customers = parseRows<{ id: string }>(customersRow?.value); const registeredCustomer = customers.some((customer)=>customer.id===input.customerId);
      if (registeredCustomer) {
        const transactionsRow = await db.appMeta.get(CUSTOMER_TRANSACTIONS_META_KEY); const existingTransactions = parseRows<Record<string,unknown>>(transactionsRow?.value);
        const invoiceTransactions: Record<string,unknown>[] = [{ id:randomId(), customerId:invoice.customerId, kind:"charge", amountMinor:totalMinor, createdAt, note:`فاتورة بيع رقم ${formatInvoiceNumber(invoice.number)}`, invoiceId:invoice.id, createdByName:input.createdBy?.name, source:"invoice-pos" }];
        if (paidMinor>0) invoiceTransactions.push({ id:randomId(), customerId:invoice.customerId, kind:"payment", amountMinor:paidMinor, createdAt, note:`مدفوع فاتورة بيع رقم ${formatInvoiceNumber(invoice.number)}`, invoiceId:invoice.id, createdByName:input.createdBy?.name, source:"invoice-pos" });
        await db.appMeta.put({ id:CUSTOMER_TRANSACTIONS_META_KEY, value:JSON.stringify([...existingTransactions,...invoiceTransactions]) });
      }
      return { invoice, created: true };
    }
  );

  if (result.created) {
    const { invoice } = result;
    await logAudit(
      "invoice",
      `حفظ فاتورة رقم ${formatInvoiceNumber(invoice.number)} بإجمالي ${formatMoney(invoice.totalMinor, invoice.currency)} لصالح ${invoice.customerName}`
    );
    await markLocalChange();
  }

  return result.invoice;
}

export async function updateInvoice(invoiceId: string, input: UpdateInvoiceInput): Promise<Invoice> {
  await requireManager("تعديل فاتورة");
  if (!invoiceId) throw new Error("معرّف الفاتورة مطلوب");
  validateEditedInvoiceLines(input.lines);

  const updatedInvoice = await db.transaction("rw", db.invoices, db.inventoryItems, db.appMeta, db.auditLog, async () => {
    const original = await db.invoices.get(invoiceId); if (!original) throw new Error("الفاتورة غير موجودة");
    const customerName = (input.customerName ?? original.customerName).trim(); if (!customerName) throw new Error("اسم العميل مطلوب");
    const customerId = (input.customerId ?? original.customerId).trim() || original.customerId || "walk_in";
    const lines = input.lines.map((line) => ({ ...line, name: line.name.trim(), components: line.components.map(component=>({...component})) }));
    const totalMinor = lines.reduce((sum,line)=>sum + line.totalMinor,0); if(!Number.isSafeInteger(totalMinor)) throw new Error("إجمالي الفاتورة أكبر من الحد الآمن");
    const paidMinor = input.paidMinor ?? original.paidMinor ?? totalMinor;
    if(!Number.isSafeInteger(paidMinor)||paidMinor<0) throw new Error("المبلغ المدفوع غير صالح");
    if(paidMinor>totalMinor) throw new Error("المدفوع لا يمكن أن يزيد عن الإجمالي؛ عدّل المدفوع أولًا");
    const remainingMinor=totalMinor-paidMinor; const updated: Invoice = { ...original, customerId, customerName, lines, totalMinor, paidMinor, remainingMinor };

    await restoreInvoiceStock(original.lines);          // 1) إلغاء الخصم القديم
    await deductInvoiceStock(updated.lines);            // 2) التحقق + إعادة الخصم بالقيم الجديدة
    await db.invoices.put(updated);                     // 3) حفظ النسخة المعدلة
    await reverseInvoiceLinkedCustomerAndSupplier(invoiceId,"update",original,updated); // 4) عكس + إعادة تطبيق الذمم
    await logAudit("invoice",`تعديل فاتورة رقم ${formatInvoiceNumber(original.number)} — إجمالي ${formatMoney(updated.totalMinor,updated.currency)}`);
    return updated;
  });

  await markLocalChange(); return updatedInvoice;
}

export async function deleteInvoice(invoiceId: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف فاتورة"); if(!invoiceId) throw new Error("معرّف الفاتورة مطلوب");
  await db.transaction("rw", db.invoices, db.inventoryItems, db.appMeta, db.auditLog, async () => {
    const original = await db.invoices.get(invoiceId); if(!original) throw new Error("الفاتورة غير موجودة");
    await restoreInvoiceStock(original.lines); await db.invoices.delete(invoiceId); await reverseInvoiceLinkedCustomerAndSupplier(invoiceId,"delete",original);
    await logAudit("invoice",`حذف فاتورة رقم ${formatInvoiceNumber(original.number)} بإجمالي ${formatMoney(original.totalMinor,original.currency)}`);
  });
  await markLocalChange();
}

export async function loadInvoices(): Promise<Invoice[]> {
  const invoices = await db.invoices.toArray();
  return invoices.sort((a, b) => b.createdAt - a.createdAt);
}
