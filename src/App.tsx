import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import SalesPage from "./features/sales/SalesPage";
import CustomersPage from "./features/customers/CustomersPage";
import SuppliersPage from "./features/suppliers/SuppliersPage";
import ExpensesPage from "./features/expenses/ExpensesPage";
import StoreSettingsPage from "./features/settings/StoreSettingsPage";
import ProductsPage from "./features/catalog/ProductsPage";
import RecipesPage from "./features/catalog/RecipesPage";
import InventoryPage from "./features/catalog/InventoryPage";
import { useCatalog } from "./features/catalog/useCatalog";
import InvoicesPage from "./features/invoices/InvoicesPage";
import UsersPage from "./features/users/UsersPage";
import ReportsPage from "./features/reports/ReportsPage";
import LoginPage from "./features/users/LoginPage";
import DeveloperCredit from "./components/DeveloperCredit";
import DailyBackupNotice from "./features/backup/DailyBackupNotice";
import DailyBackupShareButton from "./features/backup/DailyBackupShareButton";
import CashDrawerCard from "./features/cashDrawer/CashDrawerCard";
import DailyDrawerReminder from "./features/cashDrawer/DailyDrawerReminder";
import { ensureUsersSeeded, restoreSession, clearSession } from "./features/users/userRepo";
import { canAccessRoute } from "./features/users/permissions";
import { setAuditActor } from "./features/audit/actor";
import { ROLE_LABELS, type SessionUser } from "./features/users/types";
import type { CartLine } from "./features/sales/types";
import { LogoMark } from "./components/LogoMark";
import { RouteIcon } from "./components/RouteIcon";
import { DEFAULT_STORE_SETTINGS, type StoreSettings } from "./features/settings/storeSettings";
import { applyBrandingAssets } from "./lib/brandingAssets";
import { loadStoreSettings, saveStoreSettings } from "./features/settings/storeSettingsRepo";

export type RouteId =
  | "sales"
  | "products"
  | "recipes"
  | "inventory"
  | "customers"
  | "suppliers"
  | "expenses"
  | "invoices"
  | "reports"
  | "audit"
  | "users"
  | "settings";

interface Route {
  id: RouteId;
  label: string;
  description: string;
}

const routes: Route[] = [
  { id: "sales", label: "البيع", description: "شاشة بيع سريعة للمشروبات والبن بالوزن" },
  { id: "invoices", label: "الفواتير", description: "عرض الفواتير وإعادة الطباعة" },
  { id: "products", label: "المنتجات", description: "إدارة المنتجات والأسعار والتصنيفات" },
  { id: "recipes", label: "الوصفات", description: "إدارة مكونات كل مشروب وكمياتها" },
  { id: "inventory", label: "المخزون", description: "الأرصدة والحركات وتنبيهات النقص" },
  { id: "customers", label: "العملاء", description: "إدارة العملاء والمديونيات والتحصيلات" },
  { id: "suppliers", label: "الموردون", description: "إدارة الموردين والمستحقات والمدفوعات" },
  { id: "expenses", label: "المصروفات", description: "تسجيل المصروفات وأوجه الصرف" },
  { id: "reports", label: "التقارير", description: "المبيعات والفواتير والمخزون" },
  { id: "users", label: "المستخدمون", description: "المدير والكاشير والصلاحيات" },
  { id: "settings", label: "إعدادات الكافيه", description: "اسم الكافيه والشعار وبيانات الفاتورة والإيصال" }
];

const todayLabel = new Intl.DateTimeFormat("ar-u-nu-latn", {
  weekday: "long",
  day: "numeric",
  month: "long"
}).format(new Date());

export default function App() {
  const [activeRoute, setActiveRoute] = useState<RouteId>("sales");
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [recipeTarget, setRecipeTarget] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [session, setSession] = useState<SessionUser | null>(null);
  const [salesCustomerId, setSalesCustomerId] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const { catalog, loading: catalogLoading, error: catalogError, reload: reloadCatalog } = useCatalog();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    ensureUsersSeeded()
      .then(() => restoreSession())
      .then((user) => {
        if (active) {
          setSession(user);
          setAuditActor(user);
        }
      })
      .catch((caught) => {
        if (active) setAuthError(caught instanceof Error ? caught.message : "تعذر تجهيز المستخدمين");
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const isManager = session?.role === "manager";
  const allowedRoutes = useMemo(
    () => (session ? routes.filter((route) => canAccessRoute(session, route.id)) : []),
    [session]
  );

  useEffect(() => {
    if (session && !allowedRoutes.some((route) => route.id === activeRoute)) {
      setActiveRoute("sales");
    }
  }, [session, activeRoute, allowedRoutes]);

  useEffect(() => {
    const activeButton = navRef.current?.querySelector<HTMLElement>(".nav-button.active");
    activeButton?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [activeRoute]);

  useEffect(() => {
    let active = true;

    loadStoreSettings()
      .then((settings) => {
        if (active) setStoreSettings(settings);
      })
      .catch(() => {
        if (active) setStoreSettings({ ...DEFAULT_STORE_SETTINGS });
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.title = storeSettings.shopName.trim() || DEFAULT_STORE_SETTINGS.shopName;
  }, [storeSettings.shopName]);

  useEffect(() => {
    void applyBrandingAssets(storeSettings);
  }, [storeSettings.logoDataUrl, storeSettings.shopName]);

  useEffect(() => {
    const close = () => setSidebarOpen(false);
    window.addEventListener("cafe-close-modals", close);
    return () => window.removeEventListener("cafe-close-modals", close);
  }, []);

  async function handleSaveStoreSettings(nextSettings: StoreSettings): Promise<void> {
    await saveStoreSettings(nextSettings);
    setStoreSettings(nextSettings);
  }

  function handleLoggedIn(user: SessionUser) {
    setSession(user);
    setAuditActor(user);
    setActiveRoute("sales");
  }

  function handleLogout() {
    clearSession();
    setAuditActor(null);
    setSession(null);
    setCart([]);
    setActiveRoute("sales");
  }

  if (!authReady) {
    return (
      <div className="app-shell auth-shell" lang="ar" dir="rtl">
        <p className="catalog-empty">جارٍ تجهيز التطبيق...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="app-shell auth-shell" lang="ar" dir="rtl">
        {authError && <p className="form-error auth-alert" role="alert">{authError}</p>}
        <LoginPage settings={storeSettings} onLoggedIn={handleLoggedIn} />
      </div>
    );
  }

  return (
    <div className="app-shell" lang="ar" dir="rtl">
      <header className="app-header">
        <button type="button" className="brand" onClick={() => setActiveRoute("sales")} aria-label="العودة للبيع">
          <LogoMark settings={storeSettings} compact />
        </button>
        <span className="header-date">{todayLabel}</span>
        <button type="button" className="app-sidebar-toggle" onClick={() => setSidebarOpen(true)} aria-label="فتح القائمة الجانبية" title="القائمة">
          <span aria-hidden="true" className="app-sidebar-lines"><i /><i /><i /></span>
          <span className="app-sidebar-toggle-label">القائمة</span>
        </button>
        <div className="header-account">
          <span className="account-name">
            {session.name}
            <small>{ROLE_LABELS[session.role]}</small>
          </span>
          <button type="button" className="logout-button" onClick={handleLogout}>خروج</button>
        </div>
      </header>

      <div className="app-toast-stack">
        <DailyDrawerReminder currency={storeSettings.currency} />
        <DailyBackupNotice />
      </div>

      <div className="app-body">
        <nav ref={navRef} className="main-nav" aria-label="التنقل الرئيسي">
          <span className="nav-caption" aria-hidden="true">الأقسام</span>
          {allowedRoutes.map((route) => (
            <Fragment key={route.id}>
              <button
                type="button"
                className={activeRoute === route.id ? "nav-button active" : "nav-button"}
                aria-current={activeRoute === route.id ? "page" : undefined}
                onClick={() => setActiveRoute(route.id)}
                title={route.description}
              >
                <RouteIcon name={route.id} />
                <span className="nav-label">{route.label}</span>
              </button>
              {route.id === "sales" && <CashDrawerCard currency={storeSettings.currency} userName={session.name} />}
            </Fragment>
          ))}
          {!allowedRoutes.some((route) => route.id === "sales") && (
            <CashDrawerCard currency={storeSettings.currency} userName={session.name} />
          )}
        </nav>

        <main className="main-content">
          {catalogError && <p className="form-error app-alert" role="alert">{catalogError}</p>}

          {activeRoute === "sales" ? (
            <SalesPage
              drinks={catalog.drinks}
              coffees={catalog.coffees}
              inventory={catalog.inventory}
              cart={cart}
              setCart={setCart}
              settings={storeSettings}
              currentUser={session}
              requestedCustomerId={salesCustomerId}
              onRequestedCustomerConsumed={()=>setSalesCustomerId("")}
              loading={catalogLoading}
              currency={storeSettings.currency}
              onSaved={reloadCatalog}
            />
          ) : activeRoute === "products" ? (
            <ProductsPage
              catalog={catalog}
              currency={storeSettings.currency}
              onChanged={reloadCatalog}
              onEditRecipe={(drinkId) => {
                setRecipeTarget(drinkId);
                setActiveRoute("recipes");
              }}
            />
          ) : activeRoute === "recipes" ? (
            <RecipesPage
              catalog={catalog}
              initialDrinkId={recipeTarget}
              currency={storeSettings.currency}
              onChanged={reloadCatalog}
            />
          ) : activeRoute === "inventory" ? (
            <InventoryPage catalog={catalog} onChanged={reloadCatalog} currency={storeSettings.currency} />
          ) : activeRoute === "customers" ? (
            <CustomersPage currency={storeSettings.currency} onNewInvoice={(customerId)=>{ setSalesCustomerId(customerId); setActiveRoute("sales"); }} />
          ) : activeRoute === "suppliers" ? (
            <SuppliersPage currency={storeSettings.currency} />
          ) : activeRoute === "expenses" ? (
            <ExpensesPage currency={storeSettings.currency} />
          ) : activeRoute === "invoices" ? (
            <InvoicesPage settings={storeSettings} showTotals={true} isManager={isManager} />
          ) : activeRoute === "reports" ? (
            <ReportsPage catalog={catalog} settings={storeSettings} showAudit={isManager} />
          ) : activeRoute === "users" ? (
            <UsersPage currentUser={session} />
          ) : activeRoute === "settings" ? (
            <StoreSettingsPage settings={storeSettings} onSave={handleSaveStoreSettings} role="manager" />
          ) : null}

          {activeRoute === "sales" ? (
            <div className="app-footer-actions">
              <DeveloperCredit compact />
              <DailyBackupShareButton />
            </div>
          ) : activeRoute !== "settings" ? (
            <DeveloperCredit compact />
          ) : null}
        </main>
      </div>

      {sidebarOpen && (
        <div className="app-sidebar-overlay" role="presentation" onClick={() => setSidebarOpen(false)}>
          <aside className="app-sidebar" role="dialog" aria-modal="true" aria-labelledby="app-sidebar-title" onClick={(event)=>event.stopPropagation()}>
            <div className="app-sidebar-heading"><strong id="app-sidebar-title">القائمة</strong><button type="button" onClick={()=>setSidebarOpen(false)} aria-label="إغلاق القائمة">×</button></div>
            <nav className="app-sidebar-nav" aria-label="كل الأقسام">
              {allowedRoutes.map((route) => (
                <Fragment key={route.id}>
                  <button type="button" className={activeRoute===route.id?"nav-button active":"nav-button"} aria-current={activeRoute===route.id?"page":undefined} onClick={()=>{setActiveRoute(route.id);setSidebarOpen(false);}} title={route.description}>
                    <RouteIcon name={route.id}/><span className="nav-label">{route.label}</span>
                  </button>
                  {route.id==="sales" && <CashDrawerCard currency={storeSettings.currency} userName={session.name}/>}
                </Fragment>
              ))}
              {!allowedRoutes.some(route=>route.id==="sales") && <CashDrawerCard currency={storeSettings.currency} userName={session.name}/>}
            </nav>
          </aside>
        </div>
      )}
    </div>
  );
}

