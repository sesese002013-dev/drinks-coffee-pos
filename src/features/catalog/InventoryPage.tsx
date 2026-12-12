import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import AdminDeleteDialog from "../../components/AdminDeleteDialog";
import { BASE_UNITS, unitLabel, type BaseUnit } from "../../lib/units";
import { formatMoney } from "../../lib/money";
import { deleteInventoryItem, saveInventoryItem } from "./catalogRepo";
import type { Catalog, InventoryItem } from "./types";

interface EditorState {
  mode: "add" | "edit";
  id: string;
  name: string;
  baseUnit: BaseUnit;
  stockText: string;
  lowText: string;
  costText: string;
}

const emptyEditor: EditorState = {
  mode: "add",
  id: "",
  name: "",
  baseUnit: "g",
  stockText: "",
  lowText: "",
  costText: ""
};

function parseCostInput(value: string): number | null {
  const clean = value.trim();
  if (clean === "") return 0;
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return null;
  const [major, minor = ""] = clean.split(".");
  const result = Number(major) * 100 + Number(minor.padEnd(2, "0"));
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

export default function InventoryPage({
  catalog,
  onChanged,
  currency = "EGP"
}: {
  catalog: Catalog;
  onChanged: () => Promise<boolean>;
  currency?: string;
}) {
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (editor) formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [editor?.mode, editor?.id]);

  useEffect(() => {
    const close = () => { setEditor(null); setDeleteId(""); };
    window.addEventListener("cafe-close-modals", close);
    return () => window.removeEventListener("cafe-close-modals", close);
  }, []);

  const usage = useMemo(() => {
    const map = new Map<string, number>();
    for (const drink of catalog.drinks) {
      for (const component of drink.recipe) {
        map.set(component.inventoryItemId, (map.get(component.inventoryItemId) ?? 0) + 1);
      }
    }
    for (const coffee of catalog.coffees) {
      map.set(coffee.inventoryItemId, (map.get(coffee.inventoryItemId) ?? 0) + 1);
    }
    return map;
  }, [catalog.drinks, catalog.coffees]);

  const lowCount = catalog.inventory.filter((item) => item.stockQuantity <= item.lowStockLevel).length;

  function openEdit(item: InventoryItem) {
    setEditor({
      mode: "edit",
      id: item.id,
      name: item.name,
      baseUnit: item.baseUnit,
      stockText: String(item.stockQuantity),
      lowText: String(item.lowStockLevel),
      costText: item.costPerUnitMinor ? (item.costPerUnitMinor / 100).toFixed(2) : ""
    });
    setError("");
    setStatus("");
    setDeleteId("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setError("");
    setStatus("");

    const stockQuantity = Number(editor.stockText);
    const lowStockLevel = Number(editor.lowText);
    if (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0) {
      setError("الرصيد يجب أن يكون عددًا صحيحًا لا يقل عن صفر.");
      return;
    }
    if (!Number.isSafeInteger(lowStockLevel) || lowStockLevel < 0) {
      setError("حد التنبيه يجب أن يكون عددًا صحيحًا لا يقل عن صفر.");
      return;
    }
    const costPerUnitMinor = parseCostInput(editor.costText);
    if (costPerUnitMinor === null) {
      setError("تكلفة الوحدة يجب أن تكون رقمًا لا يقل عن صفر (مثال 0.08).");
      return;
    }

    setSaving(true);
    try {
      await saveInventoryItem({
        id: editor.mode === "edit" ? editor.id : undefined,
        name: editor.name,
        baseUnit: editor.baseUnit,
        stockQuantity,
        lowStockLevel,
        costPerUnitMinor
      });
      await onChanged();
      setStatus(editor.mode === "edit" ? "تم تحديث الخامة." : "تمت إضافة الخامة.");
      setEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ الخامة");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, adminPin?: string) {
    setError("");
    setStatus("");
    try {
      await deleteInventoryItem(id, adminPin);
      await onChanged();
      setDeleteId("");
      setStatus("تم حذف الخامة.");
      if (editor?.id === id) setEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر الحذف");
    }
  }


  return (
    <section className="catalog-page" aria-labelledby="inventory-title">
      <div className="catalog-heading">
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="inventory-title">المخزون</h2>
          <p>أرصدة الخامات التي تُخصم منها الوصفات والبن بالوزن، مع تنبيه عند الوصول للحد الأدنى.</p>
        </div>
        <button type="button" className="catalog-add" onClick={() => { setEditor({ ...emptyEditor }); setError(""); setStatus(""); }}>
          <span aria-hidden="true">+</span>
          خامة جديدة
        </button>
      </div>

      <div className="inventory-summary">
        <span><strong>{catalog.inventory.length}</strong> خامة</span>
        <span className={lowCount > 0 ? "inventory-low-count warn" : "inventory-low-count"}>
          <strong>{lowCount}</strong> تحت الحد الأدنى
        </span>
      </div>

      {editor && (
        <form ref={formRef} className="settings-group catalog-form" onSubmit={handleSubmit} aria-label={editor.mode === "edit" ? "تعديل خامة" : "إضافة خامة"}>
          <div className="group-heading">
            <h3>{editor.mode === "edit" ? "تعديل خامة" : "خامة جديدة"}</h3>
            <p>الوحدة تُحدد مرة واحدة؛ لا يمكن تغييرها بعد استخدام الخامة في وصفة.</p>
          </div>

          <div className="field-grid">
            <label>
              الاسم
              <input
                value={editor.name}
                onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                maxLength={80}
                required
                autoFocus
              />
            </label>
            <label>
              وحدة القياس
              <select
                value={editor.baseUnit}
                onChange={(event) => setEditor({ ...editor, baseUnit: event.target.value as BaseUnit })}
              >
                {BASE_UNITS.map((unit) => (
                  <option key={unit.value} value={unit.value}>{unit.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field-grid">
            <label>
              الرصيد الحالي
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={editor.stockText}
                onChange={(event) => setEditor({ ...editor, stockText: event.target.value })}
                placeholder="0"
                required
              />
            </label>
            <label>
              حد التنبيه
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={editor.lowText}
                onChange={(event) => setEditor({ ...editor, lowText: event.target.value })}
                placeholder="0"
                required
              />
            </label>
            <label>
              تكلفة الوحدة ({currency})
              <input
                inputMode="decimal"
                value={editor.costText}
                onChange={(event) => setEditor({ ...editor, costText: event.target.value })}
                placeholder="0.00"
              />
            </label>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="catalog-form-actions">
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ الخامة"}
            </button>
            <button type="button" className="secondary-button" onClick={() => { setEditor(null); setError(""); }}>
              إلغاء
            </button>
          </div>
        </form>
      )}

      {!editor && error && <p className="form-error" role="alert">{error}</p>}
      {!editor && status && <p className="form-success" role="status">{status}</p>}

      {catalog.inventory.length === 0 ? (
        <div className="catalog-empty">
          <strong>المخزون فارغ</strong>
          <span>أضف الخامات لتتمكن من ربطها بالوصفات.</span>
        </div>
      ) : (
        <ul className="catalog-list">
          {catalog.inventory.map((item) => {
            const isLow = item.stockQuantity <= item.lowStockLevel;
            const used = usage.get(item.id) ?? 0;
            return (
              <li className="catalog-row" key={item.id}>
                <div className="catalog-row-main">
                  <strong>{item.name}</strong>
                  <span className="catalog-meta">
                    <span className={isLow ? "stock-badge low" : "stock-badge"}>
                      {item.stockQuantity} {unitLabel(item.baseUnit)}
                    </span>
                    <span className={isLow ? "catalog-sub warn" : "catalog-sub"}>
                      {isLow ? `وصل للحد الأدنى (${item.lowStockLevel})` : `حد التنبيه: ${item.lowStockLevel}`}
                    </span>
                  </span>
                  <span className="catalog-sub">
                    {used > 0 ? `مستخدمة في ${used} وصفة/منتج` : "غير مستخدمة بعد"}
                    {item.costPerUnitMinor ? ` · تكلفة الوحدة ${formatMoney(item.costPerUnitMinor, currency)}` : ""}
                  </span>
                </div>
                <div className="catalog-row-actions">
                  <button type="button" className="secondary-button" onClick={() => openEdit(item)}>تعديل</button>
                  <button type="button" className="text-button danger" onClick={() => setDeleteId(item.id)}>حذف</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    
      {deleteId && <AdminDeleteDialog title="حذف خامة" description={catalog.inventory.find(item=>item.id===deleteId)?.name} onCancel={()=>setDeleteId("")} onConfirm={(adminPin)=>void handleDelete(deleteId,adminPin)}/>}
    </section>
  );
}
