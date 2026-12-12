import { useEffect, useRef, useState, type FormEvent } from "react";
import AdminDeleteDialog from "../../components/AdminDeleteDialog";
import { formatMoney } from "../../lib/money";
import type { Catalog, DrinkInput } from "./types";
import { deleteCoffee, deleteDrink, saveCoffee, saveDrink } from "./catalogRepo";

type ProductsTab = "drinks" | "coffee_weight";

interface EditorState {
  mode: "add" | "edit";
  tab: ProductsTab;
  id: string;
  name: string;
  category: string;
  priceText: string;
  inventoryItemId: string;
}

const emptyEditor: EditorState = {
  mode: "add",
  tab: "drinks",
  id: "",
  name: "",
  category: "",
  priceText: "",
  inventoryItemId: ""
};

function parsePriceToMinor(value: string): number | null {
  const normalized = value.replace(/[,\u066B\u066C]/g, ".").trim();
  if (!normalized) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const minor = Math.round(amount * 100);
  if (Math.abs(amount * 100 - minor) > 0.000001) return null;
  return minor;
}

function priceTextFromMinor(minor: number): string {
  return (minor / 100).toFixed(2);
}

export default function ProductsPage({
  catalog,
  currency,
  onChanged,
  onEditRecipe
}: {
  catalog: Catalog;
  currency: string;
  onChanged: () => Promise<boolean>;
  onEditRecipe: (drinkId: string) => void;
}) {
  const [tab, setTab] = useState<ProductsTab>("drinks");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState<{ id: string; kind: ProductsTab } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!editor) return;
    formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [editor?.mode, editor?.id]);

  useEffect(() => {
    const close = () => { setEditor(null); setDeleteRequest(null); };
    window.addEventListener("cafe-close-modals", close);
    return () => window.removeEventListener("cafe-close-modals", close);
  }, []);

  const money = (minor: number) => formatMoney(minor, currency);
  const gramItems = catalog.inventory.filter((item) => item.baseUnit === "g");
  const inventoryById = new Map(catalog.inventory.map((item) => [item.id, item]));

  function openAdd() {
    setEditor({ ...emptyEditor, tab });
    setError("");
    setStatus("");
    setDeleteRequest(null);
  }

  function openEditDrink(id: string) {
    const drink = catalog.drinks.find((item) => item.id === id);
    if (!drink) return;
    setEditor({
      mode: "edit",
      tab: "drinks",
      id: drink.id,
      name: drink.name,
      category: drink.category,
      priceText: priceTextFromMinor(drink.priceMinor),
      inventoryItemId: ""
    });
    setError("");
    setStatus("");
  }

  function openEditCoffee(id: string) {
    const coffee = catalog.coffees.find((item) => item.id === id);
    if (!coffee) return;
    setEditor({
      mode: "edit",
      tab: "coffee_weight",
      id: coffee.id,
      name: coffee.name,
      category: coffee.category,
      priceText: priceTextFromMinor(coffee.pricePerKiloMinor),
      inventoryItemId: coffee.inventoryItemId
    });
    setError("");
    setStatus("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setError("");
    setStatus("");

    const priceMinor = parsePriceToMinor(editor.priceText);
    if (priceMinor === null) {
      setError("أدخل سعرًا صحيحًا أكبر من صفر، بحد أقصى منزلتين عشريتين.");
      return;
    }

    setSaving(true);
    try {
      if (editor.tab === "drinks") {
        const existing = catalog.drinks.find((item) => item.id === editor.id);
        const drink: DrinkInput = {
          id: editor.mode === "edit" ? editor.id : undefined,
          name: editor.name,
          category: editor.category,
          priceMinor,
          recipe: existing
            ? existing.recipe.map((component) => ({
                inventoryItemId: component.inventoryItemId,
                quantity: component.quantity
              }))
            : []
        };
        await saveDrink(drink);
        setStatus(editor.mode === "edit" ? "تم تحديث المشروب." : "تمت إضافة المشروب.");
      } else {
        if (!editor.inventoryItemId) {
          setError("اختر خامة من المخزون ليُخصم منها البن.");
          setSaving(false);
          return;
        }
        await saveCoffee({
          id: editor.mode === "edit" ? editor.id : undefined,
          name: editor.name,
          category: editor.category,
          pricePerKiloMinor: priceMinor,
          inventoryItemId: editor.inventoryItemId
        });
        setStatus(editor.mode === "edit" ? "تم تحديث البن." : "تمت إضافة البن.");
      }
      await onChanged();
      setEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ المنتج");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, kind: ProductsTab, adminPin?: string) {
    setError("");
    setStatus("");
    try {
      if (kind === "drinks") await deleteDrink(id, adminPin);
      else await deleteCoffee(id, adminPin);
      await onChanged();
      setDeleteRequest(null);
      setStatus("تم الحذف.");
      if (editor?.id === id) setEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر الحذف");
    }
  }


  const list = tab === "drinks" ? catalog.drinks : catalog.coffees;

  return (
    <section className="catalog-page" aria-labelledby="products-title">
      <div className="catalog-heading">
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="products-title">المنتجات</h2>
          <p>أضف المشروبات والبن بالوزن وعدّل الأسعار والتصنيفات. الوصفات تُدار من صفحة الوصفات.</p>
        </div>
        <button type="button" className="catalog-add" onClick={openAdd}>
          <span aria-hidden="true">+</span>
          منتج جديد
        </button>
      </div>

      <div className="catalog-toolbar">
        <div className="segmented-control" role="tablist" aria-label="نوع المنتج">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "drinks"}
            className={tab === "drinks" ? "active" : ""}
            onClick={() => { setTab("drinks"); setEditor(null); setError(""); }}
          >
            مشروبات
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "coffee_weight"}
            className={tab === "coffee_weight" ? "active" : ""}
            onClick={() => { setTab("coffee_weight"); setEditor(null); setError(""); }}
          >
            بن بالوزن
          </button>
        </div>
        <span className="count-pill">{list.length} صنف</span>
      </div>

      {editor && (
        <form ref={formRef} className="settings-group catalog-form" onSubmit={handleSubmit} aria-label={editor.mode === "edit" ? "تعديل منتج" : "إضافة منتج"}>
          <div className="group-heading">
            <h3>{editor.mode === "edit" ? "تعديل" : "إضافة"} {editor.tab === "drinks" ? "مشروب" : "بن بالوزن"}</h3>
            <p>{editor.tab === "drinks" ? "السعر والبيانات الأساسية فقط؛ ربط المكونات من صفحة الوصفات." : "يُخصم البن بالوزن من خامة وحدتها الجرام."}</p>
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
              التصنيف
              <input
                value={editor.category}
                onChange={(event) => setEditor({ ...editor, category: event.target.value })}
                maxLength={40}
                required
                placeholder={editor.tab === "drinks" ? "قهوة، شاي، بارد..." : "بن محمص فاتح..."}
              />
            </label>
          </div>

          <div className="field-grid">
            <label>
              {editor.tab === "drinks" ? "سعر المشروب" : "سعر الكيلوجرام"}
              <input
                type="text"
                inputMode="decimal"
                value={editor.priceText}
                onChange={(event) => setEditor({ ...editor, priceText: event.target.value })}
                placeholder="0.00"
                required
                dir="ltr"
              />
            </label>
            {editor.tab === "coffee_weight" && (
              <label>
                خامة المخزون
                <select
                  value={editor.inventoryItemId}
                  onChange={(event) => setEditor({ ...editor, inventoryItemId: event.target.value })}
                  required
                >
                  <option value="">اختر الخامة</option>
                  {gramItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} — {item.stockQuantity} جم
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {editor.tab === "drinks" && editor.mode === "edit" && (
            <button type="button" className="secondary-button" onClick={() => onEditRecipe(editor.id)}>
              تعديل وصفة هذا المشروب
            </button>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="catalog-form-actions">
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ المنتج"}
            </button>
            <button type="button" className="secondary-button" onClick={() => { setEditor(null); setError(""); }}>
              إلغاء
            </button>
          </div>
        </form>
      )}

      {!editor && error && <p className="form-error" role="alert">{error}</p>}
      {!editor && status && <p className="form-success" role="status">{status}</p>}

      {list.length === 0 ? (
        <div className="catalog-empty">
          <strong>لا توجد منتجات بعد</strong>
          <span>ابدأ بإضافة أول منتج من زر «منتج جديد».</span>
        </div>
      ) : (
        <ul className="catalog-list">
          {tab === "drinks"
            ? catalog.drinks.map((drink) => (
                <li className="catalog-row" key={drink.id}>
                  <div className="catalog-row-main">
                    <strong>{drink.name}</strong>
                    <span className="catalog-meta">
                      <span className="catalog-chip">{drink.category}</span>
                      {money(drink.priceMinor)}
                    </span>
                    <span className="catalog-sub">
                      {drink.recipe.length === 0
                        ? "بلا وصفة — لن يُخصم مخزون"
                        : `${drink.recipe.length} مكونات في الوصفة`}
                    </span>
                  </div>
                  <div className="catalog-row-actions">
                    <button type="button" className="secondary-button" onClick={() => openEditDrink(drink.id)}>تعديل</button>
                    <button type="button" className="secondary-button" onClick={() => onEditRecipe(drink.id)}>الوصفة</button>
                    <button type="button" className="text-button danger" onClick={()=>setDeleteRequest({id:drink.id,kind:"drinks"})}>حذف</button>
                  </div>
                </li>
              ))
            : catalog.coffees.map((coffee) => {
                const item = inventoryById.get(coffee.inventoryItemId);
                return (
                  <li className="catalog-row" key={coffee.id}>
                    <div className="catalog-row-main">
                      <strong>{coffee.name}</strong>
                      <span className="catalog-meta">
                        <span className="catalog-chip">{coffee.category}</span>
                        {money(coffee.pricePerKiloMinor)} / كجم
                      </span>
                      <span className="catalog-sub">
                        {item ? `يُخصم من: ${item.name} — ${item.stockQuantity} جم متاحة` : "الخامة غير موجودة"}
                      </span>
                    </div>
                    <div className="catalog-row-actions">
                      <button type="button" className="secondary-button" onClick={() => openEditCoffee(coffee.id)}>تعديل</button>
                      <button type="button" className="text-button danger" onClick={()=>setDeleteRequest({id:coffee.id,kind:"coffee_weight"})}>حذف</button>
                    </div>
                  </li>
                );
              })}
        </ul>
      )}
    
      {deleteRequest && <AdminDeleteDialog title={deleteRequest.kind==="drinks"?"حذف مشروب":"حذف بن بالوزن"} onCancel={()=>setDeleteRequest(null)} onConfirm={(adminPin)=>void handleDelete(deleteRequest.id,deleteRequest.kind,adminPin)}/>}
    </section>
  );
}
