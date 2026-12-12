import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { loadCustomers, type Customer } from "../customers/customersRepo";
import { randomId } from "../../lib/id";
import { CURRENCY_CODE, coffeePriceMinor, formatMoney } from "../../lib/money";
import {
  addCoffeeWeightToCart,
  addDrinkToCart,
  calculateCartTotal,
  changeDrinkQuantity,
  removeCartLine
} from "./cart";
import type { CartLine, CoffeeWeightProduct, DrinkProduct, RequiredComponent } from "./types";
import { saveInvoice } from "../invoices/invoiceRepo";
import { Receipt } from "../invoices/Receipt";
import { formatInvoiceNumber, type Invoice } from "../invoices/types";
import type { StoreSettings } from "../settings/storeSettings";
import type { InventoryItem } from "../catalog/types";

function parseMajorToMinor(value: string): number | null {
  const clean = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return null;
  const [major, minor = ""] = clean.split(".");
  const result = Number(major) * 100 + Number(minor.padEnd(2, "0"));
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

type SalesTab = "drinks" | "coffee_weight";

const unitLabels: Record<string, string> = {
  g: "جرام",
  piece: "قطعة",
  pieces: "قطعة",
  kg: "كيلوجرام",
  ml: "مل",
  l: "لتر"
};

function formatComponent(component: RequiredComponent): string {
  const unit = unitLabels[component.unit] ?? component.unit;
  return `${component.name}: ${component.quantity} ${unit}`;
}

function normalizeSearch(value: string): string {
  return value.trim();
}

const numberFormatter = new Intl.NumberFormat("ar-u-nu-latn");

function formatWeight(grams: number): string {
  const exact = numberFormatter.format(grams);
  if (grams < 1000) return `${exact} جم`;
  return `${exact} جم ≈ ${numberFormatter.format(Number((grams / 1000).toFixed(2)))} كجم`;
}

export default function SalesPage({
  drinks,
  coffees,
  inventory,
  cart,
  setCart,
  settings,
  currentUser,
  requestedCustomerId = "",
  onRequestedCustomerConsumed = () => undefined,
  loading = false,
  currency = CURRENCY_CODE,
  onSaved
}: {
  drinks: DrinkProduct[];
  coffees: CoffeeWeightProduct[];
  inventory: InventoryItem[];
  cart: CartLine[];
  setCart: Dispatch<SetStateAction<CartLine[]>>;
  settings: StoreSettings;
  currentUser: { id: string; name: string };
  requestedCustomerId?: string;
  onRequestedCustomerConsumed?: () => void;
  loading?: boolean;
  currency?: string;
  onSaved: () => Promise<boolean>;
}) {
  const [tab, setTab] = useState<SalesTab>("drinks");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("الكل");
  const [customerChoice, setCustomerChoice] = useState("walk_in");
  const [paidText, setPaidText] = useState("");
  const [paymentChannel, setPaymentChannel] = useState("cash");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCoffeeId, setSelectedCoffeeId] = useState("");
  const [weightGramsText, setWeightGramsText] = useState("");
  const [notice, setNotice] = useState("");
  const [savingInvoice, setSavingInvoice] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const checkoutIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    loadCustomers().then((rows) => { if (active) setCustomers(rows); }).catch(() => { if (active) setCustomers([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const closeModals = () => { setSavedInvoice(null); setCheckoutError(""); };
    window.addEventListener("cafe-close-modals", closeModals);
    return () => window.removeEventListener("cafe-close-modals", closeModals);
  }, []);

  useEffect(() => {
    if (!requestedCustomerId || !customers.some((customer) => customer.id === requestedCustomerId)) return;
    setCart([]);
    setCustomerChoice(requestedCustomerId);
    setPaidText("");
    setPaymentChannel("cash");
    setSavedInvoice(null);
    setCheckoutError("");
    checkoutIdRef.current = null;
    onRequestedCustomerConsumed();
  }, [requestedCustomerId, customers, onRequestedCustomerConsumed, setCart]);

  const activeProducts = tab === "drinks" ? drinks : coffees;
  const query = normalizeSearch(search);

  const categories = useMemo(() => {
    return ["الكل", ...Array.from(new Set(activeProducts.map((product) => product.category)))];
  }, [activeProducts]);

  const filteredDrinks = useMemo(() => {
    return drinks.filter((product) => {
      const matchesCategory = category === "الكل" || product.category === category;
      const matchesQuery = !query || product.name.includes(query) || product.category.includes(query);
      return matchesCategory && matchesQuery;
    });
  }, [drinks, category, query]);

  const filteredCoffee = useMemo(() => {
    return coffees.filter((product) => {
      const matchesCategory = category === "الكل" || product.category === category;
      const matchesQuery = !query || product.name.includes(query) || product.category.includes(query);
      return matchesCategory && matchesQuery;
    });
  }, [category, coffees, query]);

  const selectedCoffee = coffees.find((product) => product.id === selectedCoffeeId);
  const parsedWeight = Number(weightGramsText);
  const validWeight = Number.isSafeInteger(parsedWeight) && parsedWeight > 0;
  const coffeePreviewMinor = selectedCoffee && validWeight
    ? coffeePriceMinor(selectedCoffee.pricePerKiloMinor, parsedWeight)
    : 0;
  const money = (minorUnits: number): string => formatMoney(minorUnits, currency);
  const inventoryById = useMemo(() => new Map(inventory.map((item) => [item.id, item])), [inventory]);

  function stockForDrink(product: DrinkProduct): { units: number; low: boolean; out: boolean } | null {
    if (product.recipe.length === 0) return null;
    let units = Number.POSITIVE_INFINITY;
    let low = false;
    for (const component of product.recipe) {
      const item = inventoryById.get(component.inventoryItemId);
      if (!item || component.quantity <= 0) continue;
      units = Math.min(units, Math.floor(item.stockQuantity / component.quantity));
      if (item.stockQuantity <= item.lowStockLevel) low = true;
    }
    if (!Number.isFinite(units)) return null;
    return { units, low: low || units <= 5, out: units <= 0 };
  }

  function stockForCoffee(product: CoffeeWeightProduct): { grams: number; low: boolean; out: boolean } | null {
    const item = inventoryById.get(product.inventoryItemId);
    if (!item) return null;
    return { grams: item.stockQuantity, low: item.stockQuantity <= item.lowStockLevel, out: item.stockQuantity <= 0 };
  }

  const selectedCoffeeStock = selectedCoffee ? stockForCoffee(selectedCoffee) : null;
  const cartTotal = calculateCartTotal(cart);
  const registeredCustomer = customerChoice !== "walk_in" && customers.some((item) => item.id === customerChoice);
  const paidInputMinor = paidText.trim() === "" ? cartTotal : parseMajorToMinor(paidText);
  const paidMinor = registeredCustomer ? paidInputMinor : cartTotal;
  const validPaidAmount = paidMinor !== null && paidMinor >= 0 && paidMinor <= cartTotal;
  const remainingMinor = validPaidAmount ? cartTotal - paidMinor! : 0;

  // كل مشروب مضاف يظل مميزًا في الشبكة، مع عدد الكميات داخل الطلب.
  const drinkQuantities = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const line of cart) {
      if (line.kind !== "drink") continue;
      quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
    }
    return quantities;
  }, [cart]);

  function switchTab(nextTab: SalesTab) {
    setTab(nextTab);
    setCategory("الكل");
    setSearch("");
    setNotice("");
  }

  function addDrink(product: DrinkProduct) {
    setCart((current) => addDrinkToCart(current, product));
    setNotice(`تمت إضافة ${product.name}`);
  }

  function addCoffee() {
    if (!selectedCoffee || !validWeight) return;

    setCart((current) => addCoffeeWeightToCart(current, selectedCoffee, parsedWeight));
    setNotice(`تمت إضافة ${parsedWeight} جرام من ${selectedCoffee.name}`);
    setWeightGramsText("");
  }

  async function handleCheckout() {
    if (cart.length === 0 || savingInvoice) return;
    setCheckoutError("");
    setNotice("");

    if (registeredCustomer && !validPaidAmount) {
      setCheckoutError(paidMinor === null ? "المبلغ المدفوع غير صالح." : paidMinor > cartTotal ? "المدفوع لا يمكن أن يزيد عن الإجمالي." : "المبلغ المدفوع غير صالح.");
      return;
    }
    const customer = customers.find((item) => item.id === customerChoice);
    const invoiceId = checkoutIdRef.current ?? randomId();
    checkoutIdRef.current = invoiceId;

    setSavingInvoice(true);
    try {
      const invoice = await saveInvoice({
        id: invoiceId,
        customerId: customerChoice,
        customerName: customer?.name ?? "زبون عابر",
        currency,
        paidMinor: registeredCustomer ? paidMinor! : cartTotal,
        paymentChannel,
        createdBy: { id: currentUser.id, name: currentUser.name },
        lines: cart
      });
      setCart([]);
      setPaidText("");
      setSavedInvoice(invoice);
      setNotice(`تم حفظ الفاتورة رقم ${formatInvoiceNumber(invoice.number)} وخصم المخزون.`);
      checkoutIdRef.current = null;
      await onSaved();
    } catch (caught) {
      setCheckoutError(caught instanceof Error ? caught.message : "تعذر حفظ الفاتورة");
      setNotice("");
    } finally {
      setSavingInvoice(false);
    }
  }

  return (
    <div className="sales-page">
      <section className="sales-toolbar" aria-label="بحث وتصنيفات المنتجات">
        <div className="segmented-control" role="tablist" aria-label="نوع المبيعات">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "drinks"}
            className={tab === "drinks" ? "active" : ""}
            onClick={() => switchTab("drinks")}
          >
            مشروبات
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "coffee_weight"}
            className={tab === "coffee_weight" ? "active" : ""}
            onClick={() => switchTab("coffee_weight")}
          >
            بن بالوزن
          </button>
        </div>

        <label className="search-field">
          <span className="sr-only">ابحث في المنتجات</span>
          <span className="search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="11" cy="11" r="6.4" />
              <path d="m16 16 4.2 4.2" />
            </svg>
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tab === "drinks" ? "ابحث عن مشروب أو تصنيف..." : "ابحث عن نوع البن..."}
          />
        </label>

        <div className="category-scroll" aria-label="التصنيفات">
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              className={category === item ? "chip active" : "chip"}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </section>

      <div className="sales-layout">
        <section className="products-section" aria-label={tab === "drinks" ? "مشروبات" : "بن بالوزن"}>
          <div className="section-heading">
            <h2>
              {tab === "drinks" ? "مشروبات" : "بن بالوزن"}
              <span className="count-pill">{tab === "drinks" ? filteredDrinks.length : filteredCoffee.length} صنف</span>
            </h2>
          </div>

          {tab === "drinks" ? (
            <div className="product-grid scrollable-grid">
              {filteredDrinks.map((product) => {
                const inCartQuantity = drinkQuantities.get(product.id) ?? 0;
                const stock = stockForDrink(product);
                return (
                  <button
                    type="button"
                    className={inCartQuantity > 0 ? "product-button in-cart" : "product-button"}
                    key={product.id}
                    onClick={() => addDrink(product)}
                    aria-label={
                      inCartQuantity > 0
                        ? `${product.name} — ${inCartQuantity} في السلة، إضافة أخرى`
                        : `إضافة ${product.name} للسلة`
                    }
                  >
                    <span className="product-category">{product.category}</span>
                    <strong>{product.name}</strong>
                    {stock && (
                      <span className={stock.out ? "product-stock out" : stock.low ? "product-stock low" : "product-stock"}>
                        {stock.out ? "منتهي" : `متاح ${stock.units}`}
                      </span>
                    )}
                    <span className="product-foot">
                      <span className="product-price">{money(product.priceMinor)}</span>
                      <span className="product-add" aria-hidden="true">
                        {inCartQuantity > 0 ? inCartQuantity : "+"}
                      </span>
                    </span>
                  </button>
                );
              })}
              {filteredDrinks.length === 0 && (
                <p className="empty-state">
                  {loading ? "جارٍ تحميل المنتجات..." : "لا توجد مشروبات مطابقة."}
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="product-grid scrollable-grid">
                {filteredCoffee.map((product) => {
                  const stock = stockForCoffee(product);
                  return (
                  <button
                    type="button"
                    className={selectedCoffeeId === product.id ? "product-button selected" : "product-button"}
                    key={product.id}
                    onClick={() => setSelectedCoffeeId(product.id)}
                  >
                    <span className="product-category">{product.category}</span>
                    <strong>{product.name}</strong>
                    {stock && (
                      <span className={stock.out ? "product-stock out" : stock.low ? "product-stock low" : "product-stock"}>
                        {stock.out ? "منتهي" : formatWeight(stock.grams)}
                      </span>
                    )}
                    <span className="product-foot">
                      <span className="product-price">{money(product.pricePerKiloMinor)}<small> / كجم</small></span>
                      <span className="product-add" aria-hidden="true">+</span>
                    </span>
                  </button>
                  );
                })}
                {filteredCoffee.length === 0 && (
                  <p className="empty-state">
                    {loading ? "جارٍ تحميل المنتجات..." : "لا يوجد بن مطابق."}
                  </p>
                )}
              </div>

              <section className="weight-panel" aria-label="إدخال وزن البن بالجرام">
                <h3>{selectedCoffee ? selectedCoffee.name : "اختر نوع البن"}</h3>
                <p className="muted">
                  {selectedCoffee
                    ? `سعر الكيلو: ${money(selectedCoffee.pricePerKiloMinor)}`
                    : "اختر نوع البن ثم أدخل الوزن."}
                </p>

                {selectedCoffeeStock && (
                  <p className={selectedCoffeeStock.out ? "weight-stock out" : selectedCoffeeStock.low ? "weight-stock low" : "weight-stock"}>
                    المتوفر: {selectedCoffeeStock.out ? "منتهي" : formatWeight(selectedCoffeeStock.grams)}
                  </p>
                )}

                <label>
                  الوزن بالجرام
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    value={weightGramsText}
                    onChange={(event) => setWeightGramsText(event.target.value)}
                    placeholder="مثال: 250"
                    disabled={!selectedCoffee}
                  />
                </label>

                <div className="weight-preview" aria-live="polite">
                  {selectedCoffee && validWeight ? (
                    <>
                      <span>{parsedWeight} جرام</span>
                      <strong>{money(coffeePreviewMinor)}</strong>
                    </>
                  ) : (
                    <span>أدخل عدد جرامات صحيحًا أكبر من صفر.</span>
                  )}
                </div>

                {selectedCoffeeStock && validWeight && parsedWeight > selectedCoffeeStock.grams && (
                  <p className="form-error weight-stock-warning">الوزن المطلوب أكبر من المتاح ({formatWeight(selectedCoffeeStock.grams)}).</p>
                )}

                <button type="button" className="primary-button" disabled={!selectedCoffee || !validWeight} onClick={addCoffee}>
                  إضافة للسلة
                </button>
              </section>
            </>
          )}
        </section>

        <aside className="cart-panel" aria-label="السلة">
          <div className="section-heading">
            <h2>السلة{cart.length > 0 && <span className="count-pill">{cart.length} صنف</span>}</h2>
            {cart.length > 0 && (
              <button type="button" className="text-button" onClick={() => setCart([])}>
                تفريغ
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div className="empty-state cart-empty">
              <svg className="empty-state-icon" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6.5 8.5h11l-1 9.3a2.2 2.2 0 0 1-2.2 2H9.7a2.2 2.2 0 0 1-2.2-2l-1-9.3Z" />
                <path d="M5 5.2h14" />
                <path d="M9 3c0 1-.9 1.2-.9 2.2M12 3c0 1-.9 1.2-.9 2.2M15 3c0 1-.9 1.2-.9 2.2" />
              </svg>
              <strong>السلة فارغة</strong>
              <span>اختر مشروبًا أو بنًا بالوزن للبدء.</span>
            </div>
          ) : (
            <ul className="cart-list">
              {cart.map((line) => (
                <li key={line.lineId} className="cart-line">
                  <div className="cart-line-main">
                    <strong>{line.name}</strong>
                    <button
                      type="button"
                      className="remove-button"
                      onClick={() => setCart((current) => removeCartLine(current, line.lineId))}
                      aria-label={`حذف ${line.name}`}
                    >
                      حذف
                    </button>
                  </div>

                  {line.kind === "drink" ? (
                    <>
                      <div className="cart-line-detail">
                        <span>{money(line.unitPriceMinor)} للوحدة</span>
                        <span>{money(line.totalMinor)}</span>
                      </div>
                      <div className="quantity-controls" aria-label={`كمية ${line.name}`}>
                        <button
                          type="button"
                          onClick={() => setCart((current) => changeDrinkQuantity(current, line.lineId, -1))}
                          aria-label="إنقاص الكمية"
                        >
                          −
                        </button>
                        <span>{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => setCart((current) => changeDrinkQuantity(current, line.lineId, 1))}
                          aria-label="زيادة الكمية"
                        >
                          +
                        </button>
                      </div>
                      {line.requiredComponents.length > 0 && (
                        <details className="recipe-preview">
                          <summary>مكونات الوصفة المحتسبة</summary>
                          <ul>
                            {line.requiredComponents.map((component) => (
                              <li key={`${component.inventoryItemId}-${component.unit}`}>{formatComponent(component)}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="cart-line-detail">
                        <span>{line.weightGrams} جرام</span>
                        <span>{money(line.totalMinor)}</span>
                      </div>
                      <div className="cart-line-detail muted">
                        <span>{money(line.pricePerKiloMinor)} / كيلوجرام</span>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          <label className="customer-picker">
            العميل
            <select value={customerChoice} onChange={(event) => setCustomerChoice(event.target.value)}>
              <option value="walk_in">زبون عابر</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </label>

          <label className="payment-channel-picker">
            الوسيلة
            <select value={paymentChannel} onChange={(event) => setPaymentChannel(event.target.value)} disabled={savingInvoice}>
              <option value="cash">النقدي في الدرج</option>
              <option value="vodafone_cash">فودافون كاش</option>
              <option value="insta_pay">إنستا باي</option>
              <option value="other">تحويلات أخرى / غيرها</option>
            </select>
          </label>

          {registeredCustomer && (
            <div className="payment-split" aria-label="المدفوع والباقي">
              <label>
                المدفوع
                <input
                  type="number"
                  min="0"
                  max={(cartTotal / 100).toFixed(2)}
                  step="0.01"
                  inputMode="decimal"
                  value={paidText}
                  onChange={(event) => setPaidText(event.target.value)}
                  placeholder={money(cartTotal)}
                  disabled={savingInvoice || cart.length === 0}
                />
              </label>
              <div className="remaining-display" aria-live="polite">
                <span>الباقي</span>
                <strong>{money(remainingMinor)}</strong>
              </div>
              <small className={paidMinor !== null && paidMinor <= cartTotal ? "field-help" : "form-error"}>
                {paidText.trim() === ""
                  ? "السداد الكامل افتراضيًا؛ يمكن إدخال مبلغ جزئي، والباقي يرحّل كمديونية على العميل."
                  : "الباقي = إجمالي الفاتورة − المدفوع. المبلغ المتبقي يُسجّل كمديونية على العميل."}
              </small>
            </div>
          )}

          <div className="cart-total">
            <span className="cart-total-label">الإجمالي<small>{cart.length} صنف</small></span>
            <strong>{money(cartTotal)}</strong>
          </div>

          {checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}

          <p className="phase-note">
            حفظ الفاتورة يخصم الخامات من المخزون مرة واحدة فقط، ولو تكرر الضغط لا تُحسب مرتين.
          </p>
          <button
            type="button"
            className="primary-button checkout-button"
            disabled={cart.length === 0 || savingInvoice}
            onClick={() => void handleCheckout()}
          >
            {savingInvoice ? "جارٍ حفظ الفاتورة..." : "حفظ الفاتورة"}
          </button>
        </aside>
      </div>

      <p className="notice" aria-live="polite">{notice}</p>

      {savedInvoice && (
        <Receipt
          invoice={savedInvoice}
          settings={settings}
          onClose={() => setSavedInvoice(null)}
        />
      )}
    </div>
  );
}
