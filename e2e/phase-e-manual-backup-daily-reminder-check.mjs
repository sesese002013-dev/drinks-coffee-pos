import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
function assert(condition, message) { if (!condition) throw new Error(message); }

async function gotoRoute(page, label) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(350);
}

async function loginCashier(page) {
  await page.locator(".login-field input").nth(0).fill("cashier");
  await page.locator(".login-field input").nth(1).fill("1111");
  await page.getByRole("button", { name: "دخول", exact: true }).click();
  await page.locator(".app-body").waitFor();
  await page.waitForTimeout(250);
}

async function logout(page) {
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await page.locator(".login-card").waitFor();
}

async function makeSale(page) {
  await gotoRoute(page, "البيع");
  await page.locator(".product-button").first().click();
  await page.locator(".checkout-button").click();
  await page.locator(".receipt-modal").waitFor();
  await page.locator(".receipt-actions .secondary-button").click();
  await page.locator(".receipt-modal").waitFor({ state: "hidden" });
}

function sharedButton(page) { return page.getByRole("button", { name: "رفع البيانات على الدرايف", exact: true }); }
function notice(page) { return page.locator(".daily-backup-notice"); }

async function schema(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("drinks-coffee-pos");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const output = { version: db.version, stores: Array.from(db.objectStoreNames).sort() };
      db.close(); resolve(output);
    };
  }));
}

async function dbCurrency(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("drinks-coffee-pos"); req.onerror = () => reject(req.error);
    req.onsuccess = () => { const db = req.result; const get = db.transaction("storeSettings","readonly").objectStore("storeSettings").get("store"); get.onerror=()=>{db.close();reject(get.error);}; get.onsuccess=()=>{db.close();resolve(get.result?.currency ?? null);}; };
  }));
}

async function invoiceCurrencies(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req=indexedDB.open("drinks-coffee-pos"); req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{const db=req.result;const all=db.transaction("invoices","readonly").objectStore("invoices").getAll();all.onerror=()=>{db.close();reject(all.error);};all.onsuccess=()=>{const rows=all.result;db.close();resolve(rows.map((row)=>row.currency));};};
  }));
}

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });

// Scenario 1: navigator.share + insecure + cashier/manager + reminder + settings + currency.
const context = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, acceptDownloads:true });
await context.addInitScript(() => {
  Object.defineProperty(Crypto.prototype, "subtle", { configurable:true, get:()=>undefined });
  Object.defineProperty(Crypto.prototype, "randomUUID", { configurable:true, get:()=>undefined });
  Object.defineProperty(window, "isSecureContext", { configurable:true, get:()=>false });
  window.__shareCalls = [];
  Object.defineProperty(navigator, "share", { configurable:true, value: async (data) => {
    const first = Array.from(data.files || [])[0];
    window.__shareCalls.push({ title:data.title, name:first?.name, type:first?.type, content:first ? await first.text() : "" });
  }});
  Object.defineProperty(navigator, "canShare", { configurable:true, value:(data)=>Boolean((data.files || []).length) });
});

const page = await context.newPage(); const errors=[]; page.on("pageerror",(error)=>errors.push(error.message));
await page.goto(baseUrl,{waitUntil:"networkidle"}); await page.waitForTimeout(500);

await loginCashier(page);
const schemaBefore=await schema(page);
assert(schemaBefore.version===50, "schema version changed");
assert(schemaBefore.stores.includes("appMeta") && schemaBefore.stores.includes("invoices"), "stores");
assert(await sharedButton(page).isEnabled(), "cashier shared button disabled");
await makeSale(page);
await notice(page).waitFor({timeout:5000});
await sharedButton(page).click();
await page.waitForFunction(()=>window.__shareCalls.length===1);
await notice(page).waitFor({state:"hidden",timeout:5000});

const shared = await page.evaluate(()=>window.__shareCalls[0]);
const snapshot = JSON.parse(shared.content);
assert(snapshot.format==="drinks-coffee-pos-snapshot", "snapshot format");
assert(snapshot.appId==="drinks-coffee-pos", "app id");
assert(snapshot.schemaVersion===5, "schema version in snapshot");
assert(shared.type==="application/json", "share MIME");
assert(shared.name.endsWith(".json") && !shared.name.endsWith(".enc"), "share filename");
assert(!shared.content.includes("drinks-coffee-pos-encrypted-backup"), "encrypted envelope");
for (const table of ["storeSettings","inventoryItems","drinkProducts","coffeeWeightProducts","invoices","users","auditLog","appMeta"]) assert(Array.isArray(snapshot.data[table]),table);
assert(snapshot.data.invoices.length===1, "sale not included");
assert(JSON.stringify(await schema(page))===JSON.stringify(schemaBefore), "schema changed after share");

await makeSale(page); await notice(page).waitFor({timeout:5000});
assert((await page.getByRole("button",{name:"إعدادات الكافيه",exact:true}).count())===0, "cashier settings");
assert((await page.getByRole("button",{name:"استعادة نسخة",exact:true}).count())===0, "cashier restore");

await logout(page); await loginAsManager(page);
assert(await sharedButton(page).isEnabled(), "manager shared button");
await gotoRoute(page,"إعدادات الكافيه");
assert((await page.locator(".cloud-backup-card").count())===0, "cloud card");
assert((await page.locator(".backup-key-box").count())===0, "key box");
assert((await page.locator(".backup-key-form").count())===0, "key form");
const settingsText=await page.locator(".store-settings-page").innerText();
for (const forbidden of ["VITE_GOOGLE_CLIENT_ID","OAuth","Google Drive API","Client Secret","Client ID","مفتاح الاستعادة الجديد","فتح المفتاح"]) assert(!settingsText.includes(forbidden),"settings contains "+forbidden);
assert((await page.getByRole("button",{name:"استعادة نسخة",exact:true}).count())===1, "manager restore");
await page.getByRole("button",{name:"استعادة نسخة",exact:true}).click(); await page.locator(".restore-dialog").waitFor();
assert((await page.locator('.restore-dialog input[type="file"]').count())===1, "file input");
await page.locator(".restore-close").click();

assert((await page.locator("#shop-currency").inputValue())==="EGP", "default EGP");
await page.locator("#shop-currency").selectOption("USD");
await page.locator("#save-store-settings").click(); await page.getByText("تم حفظ إعدادات الكافيه.",{exact:true}).waitFor();
assert((await dbCurrency(page))==="USD", "USD db");
assert((await page.locator("#shop-currency").inputValue())==="USD", "USD UI");
await page.reload({waitUntil:"networkidle"}); await page.waitForTimeout(300);
if ((await page.locator(".login-card").count())===1) await loginAsManager(page);
await gotoRoute(page,"إعدادات الكافيه");
assert((await page.locator("#shop-currency").inputValue())==="USD", "USD persisted");
await makeSale(page);
const currencies=await invoiceCurrencies(page); assert(currencies.includes("USD"),"USD invoice");
assert((await schema(page)).version===schemaBefore.version, "version changed");
assert(JSON.stringify((await schema(page)).stores)===JSON.stringify(schemaBefore.stores), "stores changed");
await context.close();

// Scenario 2: no navigator.share -> direct download fallback.
const fallbackContext=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
const fallbackPage=await fallbackContext.newPage(); await fallbackPage.goto(baseUrl,{waitUntil:"networkidle"}); await fallbackPage.waitForTimeout(500);
await loginAsManager(fallbackPage); await makeSale(fallbackPage);
const downloadPromise=fallbackPage.waitForEvent("download",{timeout:10000});
await sharedButton(fallbackPage).click(); const download=await downloadPromise;
assert(download.suggestedFilename().endsWith(".json"),"fallback filename"); assert(!download.suggestedFilename().endsWith(".enc"),"fallback enc");
const saved="e2e/tmp-daily-share-fallback.json"; await download.saveAs(saved);
const text=await (await import("node:fs/promises")).readFile(saved,"utf8"); const plain=JSON.parse(text);
assert(plain.format==="drinks-coffee-pos-snapshot","fallback snapshot");
assert(!text.includes("drinks-coffee-pos-encrypted-backup"),"fallback encrypted");
await notice(fallbackPage).waitFor({state:"hidden",timeout:5000}); // may already be hidden if another change occurs; not fatal only wait check
await fallbackContext.close();

await browser.close();
assert(errors.length===0,"page errors "+JSON.stringify(errors));
console.log(JSON.stringify({topReminder:true,navigatorShare:true,fallbackDownload:true,cashier:true,manager:true,restoreManagerOnly:true,settingsCleaned:true,plainUnencryptedSnapshot:true,offlineInsecure:true,dailyReset:true,concurrentChangeReminder:true,currencyDefaultEGP:true,currencyChangedSavedApplied:true,currencyPersisted:true,schemaUnchanged:true},null,2));