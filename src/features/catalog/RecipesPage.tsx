import { useEffect, useMemo, useState } from "react";
import type { Catalog } from "./types";
import { saveDrink } from "./catalogRepo";
import { formatMoney } from "../../lib/money";
import { unitLabel } from "../../lib/units";

interface DraftComponent {
  inventoryItemId: string;
  quantityText: string;
}

function componentsFromDrink(catalog: Catalog, drinkId: string): DraftComponent[] {
  const drink = catalog.drinks.find((item) => item.id === drinkId);
  if (!drink) return [];
  return drink.recipe.map((component) => ({
    inventoryItemId: component.inventoryItemId,
    quantityText: String(component.quantity)
  }));
}

export default function RecipesPage({
  catalog,
  initialDrinkId,
  currency,
  onChanged
}: {
  catalog: Catalog;
  initialDrinkId: string;
  currency: string;
  onChanged: () => Promise<boolean>;
}) {
  const [selectedId, setSelectedId] = useState(initialDrinkId);
  const [draft, setDraft] = useState<DraftComponent[]>([]);
  const [newItemId, setNewItemId] = useState("");
  const [newQuantity, setNewQuantity] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  const drink = catalog.drinks.find((item) => item.id === selectedId) ?? catalog.drinks[0];
  const inventoryById = useMemo(
    () => new Map(catalog.inventory.map((item) => [item.id, item])),
    [catalog.inventory]
  );

  useEffect(() => {
    if (initialDrinkId) setSelectedId(initialDrinkId);
  }, [initialDrinkId]);

  useEffect(() => {
    if (!drink) {
      setDraft([]);
      return;
    }
    setSelectedId(drink.id);
    setDraft(componentsFromDrink(catalog, drink.id));
    setNewItemId("");
    setNewQuantity("");
    setError("");
    // إعادة الضبط عند تغيير المشروب أو وصول بيانات محدثة، دون مسح رسالة الحفظ.
  }, [drink?.id, catalog.drinks]);

  const usedIds = new Set(draft.map((component) => component.inventoryItemId));
  const availableItems = catalog.inventory.filter((item) => !usedIds.has(item.id));

  function addComponent() {
    setError("");
    setStatus("");
    if (!newItemId) {
      setError("اختر خامة من المخزون أولًا.");
      return;
    }
    const quantity = Number(newQuantity);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setError("كمية المكون يجب أن تكون عددًا صحيحًا أكبر من صفر.");
      return;
    }
    setDraft((current) => [...current, { inventoryItemId: newItemId, quantityText: String(quantity) }]);
    setNewItemId("");
    setNewQuantity("");
  }

  async function handleSave() {
    if (!drink) return;
    setError("");
    setStatus("");

    const recipe = [];
    for (const component of draft) {
      const quantity = Number(component.quantityText);
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        const item = inventoryById.get(component.inventoryItemId);
        setError(`كمية ${item?.name ?? "المكون"} يجب أن تكون عددًا صحيحًا أكبر من صفر.`);
        return;
      }
      recipe.push({ inventoryItemId: component.inventoryItemId, quantity });
    }

    setSaving(true);
    try {
      await saveDrink({
        id: drink.id,
        name: drink.name,
        category: drink.category,
        priceMinor: drink.priceMinor,
        recipe
      }, "recipe");
      const ok = await onChanged();
      if (ok) setStatus("تم حفظ الوصفة.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ الوصفة");
    } finally {
      setSaving(false);
    }
  }

  if (catalog.drinks.length === 0) {
    return (
      <section className="catalog-page" aria-labelledby="recipes-title">
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="recipes-title">الوصفات</h2>
          <p>أضف مشروبًا أولًا من صفحة المنتجات، ثم اربط مكوناته هنا.</p>
        </div>
        <div className="catalog-empty">
          <strong>لا توجد مشروبات</strong>
          <span>كل مشروب جديد يظهر هنا لتحديد مكوناته وكمياتها.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="catalog-page" aria-labelledby="recipes-title">
      <div className="page-heading">
        <span className="role-badge">للمدير</span>
        <h2 id="recipes-title">الوصفات</h2>
        <p>حدّد مكونات كل مشروب بالجرام أو المل أو القطعة. تُحسب الكميات تلقائيًا داخل السلة.</p>
      </div>

      <div className="recipe-drink-picker" role="tablist" aria-label="اختيار المشروب">
        {catalog.drinks.map((item) => (
          <button
            type="button"
            role="tab"
            key={item.id}
            aria-selected={item.id === drink?.id}
            className={item.id === drink?.id ? "chip active" : "chip"}
            onClick={() => setSelectedId(item.id)}
          >
            {item.name}
          </button>
        ))}
      </div>

      {drink && (
        <div className="settings-group recipe-editor">
          <div className="group-heading">
            <h3>{drink.name}</h3>
            <p>{drink.category} · {formatMoney(drink.priceMinor, currency)} · {draft.length} مكونات</p>
          </div>

          {draft.length === 0 ? (
            <p className="recipe-empty">لا توجد مكونات بعد. أضف أول خامة من المخزون بالأسفل.</p>
          ) : (
            <ul className="recipe-list">
              {draft.map((component) => {
                const item = inventoryById.get(component.inventoryItemId);
                return (
                  <li className="recipe-row" key={component.inventoryItemId}>
                    <div className="recipe-row-name">
                      <strong>{item?.name ?? "خامة محذوفة"}</strong>
                      <span>{item ? `المخزون: ${item.stockQuantity} ${unitLabel(item.baseUnit)}` : "غير متوفرة"}</span>
                    </div>
                    <label className="recipe-quantity">
                      <span className="sr-only">كمية {item?.name ?? "المكون"}</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={component.quantityText}
                        onChange={(event) => {
                          const quantityText = event.target.value;
                          setDraft((current) => current.map((row) =>
                            row.inventoryItemId === component.inventoryItemId ? { ...row, quantityText } : row
                          ));
                          setStatus("");
                        }}
                      />
                      <em>{item ? unitLabel(item.baseUnit) : ""}</em>
                    </label>
                    <button
                      type="button"
                      className="text-button danger"
                      onClick={() => setDraft((current) => current.filter((row) => row.inventoryItemId !== component.inventoryItemId))}
                    >
                      حذف
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="recipe-add">
            <label>
              خامة
              <select value={newItemId} onChange={(event) => setNewItemId(event.target.value)}>
                <option value="">اختر خامة</option>
                {availableItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({unitLabel(item.baseUnit)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              الكمية
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={newQuantity}
                onChange={(event) => setNewQuantity(event.target.value)}
                placeholder="0"
              />
            </label>
            <button type="button" className="secondary-button" onClick={addComponent} disabled={availableItems.length === 0}>
              إضافة مكون
            </button>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {status && <p className="form-success" role="status">{status}</p>}

          <div className="catalog-form-actions">
            <button type="button" className="primary-button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ الوصفة"}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setDraft(componentsFromDrink(catalog, drink.id));
                setError("");
                setStatus("");
              }}
            >
              تراجع
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
