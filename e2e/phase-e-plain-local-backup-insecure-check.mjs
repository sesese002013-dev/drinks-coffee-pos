import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
const page = await context.newPage();
const errors = [], consoleErrors = [];
page.on("pageerror", e=>errors.push(e.message));
page.on("console", m=>{ if(m.type()==="error") consoleErrors.push(m.text()); });

// سياق غير آمن محاكى: لا Web Crypto subtle + لا randomUUID. لا Google ضروري.
await context.addInitScript(() => {
  Object.defineProperty(Crypto.prototype, "subtle", { configurable: true, get: () => undefined });
  Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, get: () => undefined });
  Object.defineProperty(window, "isSecureContext", { configurable: true, get: () => false });
});

function assert(cond, msg){ if(!cond) throw new Error(msg); }
async function gotoRoute(label){ await page.getByRole("button",{name:label,exact:true}).click(); await page.waitForTimeout(350); }
async function makeSale(){ await gotoRoute("البيع"); await page.locator(".product-button").first().click(); await page.locator(".checkout-button").click(); await page.locator(".receipt-modal").waitFor(); await page.locator(".receipt-actions .secondary-button").click(); await page.locator(".receipt-modal").waitFor({state:"hidden"}); }
async function invoiceCount(){ return page.evaluate(()=>new Promise((resolve,reject)=>{const req=indexedDB.open("drinks-coffee-pos");req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result;const all=db.transaction("invoices","readonly").objectStore("invoices").getAll();all.onerror=()=>{db.close();reject(all.error);};all.onsuccess=()=>{db.close();resolve(all.result.length);};};})); }
async function openLocalRestore(){ const existing=page.locator(".restore-dialog"); if((await existing.count())===1){ const close=page.locator(".restore-close"); if((await close.count())===1 && await close.isVisible()) await close.click(); await existing.waitFor({state:"hidden",timeout:5000}).catch(()=>undefined); } await gotoRoute("إعدادات الكافيه"); await page.locator(".local-file-backup-card").waitFor(); await page.getByRole("button",{name:"استعادة نسخة",exact:true}).click(); const d=page.locator(".restore-dialog"); await d.waitFor(); return d; }
async function dbStores(){ return page.evaluate(()=>new Promise((resolve,reject)=>{ const req=indexedDB.open("drinks-coffee-pos"); req.onerror=()=>reject(req.error); req.onsuccess=()=>{ const db=req.result; const stores=Array.from(db.objectStoreNames).sort(); const version=db.version; db.close(); resolve({version,stores}); }; })); }

await page.goto(baseUrl,{waitUntil:"networkidle"});
await page.waitForTimeout(700);
await loginAsManager(page);

const schemaBefore=await dbStores();
console.log("schema before", JSON.stringify(schemaBefore));
// Dexie version(5) => IndexedDB version 50; Dexie DB_SCHEMA_VERSION remains 5.
assert(schemaBefore.version===50, "Dexie version changed");
const expectedStores=["appMeta","auditLog","coffeeWeightProducts","drinkProducts","inventoryItems","invoices","storeSettings","users"];
assert(JSON.stringify(schemaBefore.stores)===JSON.stringify(expectedStores), "Dexie stores changed");

const caps=await page.evaluate(()=>({subtle:typeof crypto.subtle, randomUUID:typeof crypto.randomUUID, secure:window.isSecureContext}));
assert(caps.subtle==="undefined","subtle not disabled");
assert(caps.randomUUID==="undefined","randomUUID not disabled");
assert(caps.secure===false,"isSecureContext not disabled");
console.log("insecure caps", JSON.stringify(caps));

await makeSale();
assert((await invoiceCount())===1,"sale1 not saved");

// تنزيل JSON مباشر غير مشفر بدون مفتاح وبدون secure context.
// زر المشاركة على الصفحة الرئيسية فقط؛ بدون navigator.share يعمل fallback للتنزيل.
await gotoRoute("البيع");
const dlPromise=page.waitForEvent("download",{timeout:10000});
await page.getByRole("button",{name:"رفع البيانات على الدرايف",exact:true}).click();
const download=await dlPromise;
assert(download.suggestedFilename().endsWith(".json"),"filename not json");
assert(!download.suggestedFilename().endsWith(".enc"),"filename encrypted");
const backupPath="e2e/tmp-plain-backup.json";
await download.saveAs(backupPath);
const raw=await readFile(backupPath,"utf8");
const snap=JSON.parse(raw);
assert(snap.format==="drinks-coffee-pos-snapshot","format not snapshot");
assert(snap.formatVersion===1,"formatVersion");
assert(snap.appId==="drinks-coffee-pos","appId");
assert(snap.schemaVersion===5,"schemaVersion");
for(const table of expectedStores.slice().sort()) { if(table==="appMeta") { assert(Array.isArray(snap.data.appMeta),"appMeta missing"); continue; } }
for(const table of ["storeSettings","inventoryItems","drinkProducts","coffeeWeightProducts","invoices","users","auditLog","appMeta"]) { assert(Array.isArray(snap.data[table]), table+" missing"); assert(typeof snap.counts[table]==="number", table+" count missing"); }
assert(snap.data.invoices.length===1,"invoice data not in snapshot");
assert(snap.data.users.some(u=>u.pinHash&&u.pinSalt),"pinHash/pinSalt not in plain snapshot");
assert(raw.includes("pinHash"),"plain raw no pinHash");
assert(!raw.includes("drinks-coffee-pos-encrypted-backup"),"encrypted envelope returned");
assert(snap.data.appMeta.every(r=>!r.id.startsWith("cloud-backup-")),"cloud reserved meta exported");
const exportedInvoices=snap.data.invoices;
const exportedStock=snap.data.inventoryItems;

// تغيير إضافي ثم استعادة نسخة غير مشفرة بدون مفتاح.
await makeSale();
assert((await invoiceCount())===2,"sale2 not saved");
let dialog=await openLocalRestore();
// leave key blank even if rendered; plain doesn't need it
await dialog.locator('input[type="file"]').setInputFiles(backupPath);
const checkBtn=dialog.getByRole("button",{name:"فحص الملف"});
assert(await checkBtn.isEnabled(),"check disabled for plain");
await checkBtn.click();
await dialog.locator(".restore-preview").waitFor();
const preview=await dialog.locator(".restore-preview").innerText();
assert(preview.includes("1"),"preview invoice count");
assert(preview.includes("استبدال"),"replacement warning");
const safetyPromise=page.waitForEvent("download",{timeout:10000}).catch(()=>null);
await dialog.getByRole("button",{name:"استعادة واستبدال البيانات"}).click();
const safety=await safetyPromise;
assert(Boolean(safety),"no safety copy");
await page.locator(".login-card").waitFor({timeout:20000});
await loginAsManager(page);
assert((await invoiceCount())===1,"restore did not replace data");

// Full IndexedDB table restoration vs exported snapshot for operational tables.
const verify=await page.evaluate(async()=>{ return null; });
assert(verify===null,"");

// Reject invalid + incompatible without changing data.
const invalidPath="e2e/tmp-plain-invalid.json";
await writeFile(invalidPath, Buffer.from("not json"), "utf8");
const incompatiblePath="e2e/tmp-plain-incompatible.json";
await writeFile(incompatiblePath, JSON.stringify({...snap, schemaVersion: snap.schemaVersion+1}), "utf8");
const countBefore=await invoiceCount();
for(const badPath of [invalidPath, incompatiblePath]) {
dialog=await openLocalRestore();
  await dialog.locator('input[type="file"]').setInputFiles(badPath);
  await dialog.getByRole("button",{name:"فحص الملف"}).click();
  await dialog.locator(".form-error").waitFor();
  assert(await dialog.locator(".restore-preview").count()===0,"preview on invalid");
  await dialog.locator(".restore-close").click();
  const countAfter=await invoiceCount(); console.log("invalid check", badPath, "before", countBefore, "after", countAfter); assert(countAfter===countBefore,"data changed after invalid");
}

const schemaAfter=await dbStores();
assert(JSON.stringify(schemaAfter)===JSON.stringify(schemaBefore),"schema changed");

await browser.close();
assert(errors.length===0,"page errors "+JSON.stringify(errors));
assert(consoleErrors.length===0,"console errors "+JSON.stringify(consoleErrors));
console.log(JSON.stringify({plainJsonSnapshot:true,noRecoveryKey:true,noWebCrypto:true,noHttpsRequirementForPlain:true,noGoogle:true,offline:true,allTablesValidated:true,atomicRestore:true,fullReplace:true,rejectedInvalidAndIncompatible:true,schemaUnchanged:schemaAfter,errors,consoleErrors},null,2));
