import { db } from "../../db/db";
import { randomId } from "../../lib/id";
import { logAudit } from "../audit/auditRepo";
import { markLocalChange } from "../backup/stateRepo";
import { requireDeletePermission } from "../users/deleteAuthorization";
import { isBaseUnit, type BaseUnit } from "../../lib/units";
import { buildSeedData } from "./catalogSeed";
import type {
  Catalog,
  CoffeeInput,
  DrinkInput,
  InventoryInput,
  InventoryItem,
  StoredCoffeeWeightProduct,
  StoredDrinkProduct
} from "./types";

const SEED_KEY = "catalog-seed";
const SEED_VERSION = "1";

function newId(prefix: string): string {
  return `${prefix}-${randomId()}`;
}

function assertText(value: string, name: string, maxLength: number): string {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) throw new Error(`${name} مطلوب`);
  if (clean.length > maxLength) throw new Error(`${name} أطول من الحد المسموح`);
  return clean;
}

function assertWholeNumber(value: number, name: string, min: number): number {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error(`${name} يجب أن يكون عددًا صحيحًا لا يقل عن ${min}`);
  }
  return value;
}

async function ensureSeeded(): Promise<void> {
  const seeded = await db.appMeta.get(SEED_KEY);
  if (seeded?.value === SEED_VERSION) return;

  const seed = buildSeedData();
  await db.transaction("rw", db.inventoryItems, db.drinkProducts, db.coffeeWeightProducts, db.appMeta, async () => {
    await db.inventoryItems.bulkPut(seed.inventory);
    await db.drinkProducts.bulkPut(seed.drinks);
    await db.coffeeWeightProducts.bulkPut(seed.coffees);
    await db.appMeta.put({ id: SEED_KEY, value: SEED_VERSION });
  });
  // بيانات جديدة كُتبت فعلًا (بذرة أول مرة): تعتبر تغييرات محلية تحتاج نسخًا.
  await markLocalChange();
}

function byName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export async function loadCatalog(): Promise<Catalog> {
  await ensureSeeded();

  const [inventory, drinks, coffees] = await Promise.all([
    db.inventoryItems.toArray(),
    db.drinkProducts.toArray(),
    db.coffeeWeightProducts.toArray()
  ]);

  const inventoryById = new Map(inventory.map((item) => [item.id, item]));

  return {
    inventory: byName(inventory),
    drinks: byName(drinks).map((drink) => ({
      kind: "drink" as const,
      id: drink.id,
      name: drink.name,
      category: drink.category,
      priceMinor: drink.priceMinor,
      recipe: drink.recipe.flatMap((component) => {
        const item = inventoryById.get(component.inventoryItemId);
        if (!item) return [];
        return [{
          inventoryItemId: item.id,
          name: item.name,
          quantity: component.quantity,
          unit: item.baseUnit
        }];
      })
    })),
    coffees: byName(coffees).map((coffee) => ({
      kind: "coffee_weight" as const,
      id: coffee.id,
      name: coffee.name,
      category: coffee.category,
      pricePerKiloMinor: coffee.pricePerKiloMinor,
      inventoryItemId: coffee.inventoryItemId
    }))
  };
}

export async function saveInventoryItem(input: InventoryInput): Promise<string> {
  const name = assertText(input.name, "اسم الخامة", 80);
  if (!isBaseUnit(input.baseUnit)) throw new Error("وحدة القياس غير مدعومة");
  const baseUnit: BaseUnit = input.baseUnit;
  const stockQuantity = assertWholeNumber(input.stockQuantity, "الرصيد", 0);
  const lowStockLevel = assertWholeNumber(input.lowStockLevel, "حد التنبيه", 0);
  const id = input.id ?? newId("inv");
  const existing = input.id ? await db.inventoryItems.get(input.id) : undefined;

  if (input.id && !existing) throw new Error("الخامة غير موجودة");
  if (existing && existing.baseUnit !== baseUnit && (await countInventoryUsage(input.id!)) > 0) {
    throw new Error("لا يمكن تغيير وحدة خامة مستخدمة في وصفة أو بن بالوزن");
  }
  const costPerUnitMinor =
    input.costPerUnitMinor === undefined
      ? existing?.costPerUnitMinor ?? 0
      : assertWholeNumber(input.costPerUnitMinor, "تكلفة الوحدة", 0);

  const item: InventoryItem = { id, name, baseUnit, stockQuantity, lowStockLevel, costPerUnitMinor, updatedAt: Date.now() };
  await db.inventoryItems.put(item);
  await logAudit("inventory", `${input.id ? "عدّل" : "أضاف"} خامة «${name}» — الرصيد ${stockQuantity}`);
  await markLocalChange();
  return id;
}

async function countInventoryUsage(inventoryItemId: string): Promise<number> {
  const [drinks, coffees] = await Promise.all([
    db.drinkProducts.toArray(),
    db.coffeeWeightProducts.toArray()
  ]);
  const inRecipes = drinks.filter((drink) =>
    drink.recipe.some((component) => component.inventoryItemId === inventoryItemId)
  ).length;
  const inCoffees = coffees.filter((coffee) => coffee.inventoryItemId === inventoryItemId).length;
  return inRecipes + inCoffees;
}

export async function deleteInventoryItem(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف خامة");
  const usage = await countInventoryUsage(id);
  if (usage > 0) {
    throw new Error("لا يمكن حذف خامة مستخدمة في وصفة أو بن بالوزن");
  }
  const existing = await db.inventoryItems.get(id);
  await db.inventoryItems.delete(id);
  await logAudit("inventory", `حذف خامة «${existing?.name ?? id}»`);
  await markLocalChange();
}

export async function saveDrink(input: DrinkInput, audit: "product" | "recipe" = "product"): Promise<string> {
  const name = assertText(input.name, "اسم المشروب", 80);
  const category = assertText(input.category, "التصنيف", 40);
  const priceMinor = assertWholeNumber(input.priceMinor, "السعر", 0);
  if (priceMinor === 0) throw new Error("سعر المشروب يجب أن يكون أكبر من صفر");

  const inventory = await db.inventoryItems.toArray();
  const inventoryIds = new Set(inventory.map((item) => item.id));
  const seen = new Set<string>();
  const recipe = input.recipe.map((component) => {
    if (!inventoryIds.has(component.inventoryItemId)) {
      throw new Error("أحد مكونات الوصفة لم يعد موجودًا في المخزون");
    }
    if (seen.has(component.inventoryItemId)) {
      throw new Error("لا يمكن تكرار الخامة نفسها في الوصفة");
    }
    seen.add(component.inventoryItemId);
    return {
      inventoryItemId: component.inventoryItemId,
      quantity: assertWholeNumber(component.quantity, "كمية المكون", 1)
    };
  });

  const id = input.id ?? newId("drink");
  if (input.id && !(await db.drinkProducts.get(input.id))) {
    throw new Error("المشروب غير موجود");
  }

  const drink: StoredDrinkProduct = { id, name, category, priceMinor, recipe, updatedAt: Date.now() };
  await db.drinkProducts.put(drink);
  if (audit === "recipe") {
    await logAudit("recipe", `عدّل وصفة «${name}» (${recipe.length} مكونات)`);
  } else {
    await logAudit("product", `${input.id ? "عدّل" : "أضاف"} مشروب «${name}» بسعر ${(priceMinor / 100).toFixed(2)}`);
  }
  await markLocalChange();
  return id;
}

export async function deleteDrink(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف مشروب");
  const existing = await db.drinkProducts.get(id);
  await db.drinkProducts.delete(id);
  await logAudit("product", `حذف مشروب «${existing?.name ?? id}»`);
  await markLocalChange();
}

export async function saveCoffee(input: CoffeeInput): Promise<string> {
  const name = assertText(input.name, "اسم البن", 80);
  const category = assertText(input.category, "التصنيف", 40);
  const pricePerKiloMinor = assertWholeNumber(input.pricePerKiloMinor, "سعر الكيلو", 1);

  const item = await db.inventoryItems.get(input.inventoryItemId);
  if (!item) throw new Error("اختر خامة موجودة في المخزون");
  if (item.baseUnit !== "g") throw new Error("بن الوزن يحتاج خامة وحدتها الجرام");

  const id = input.id ?? newId("coffee");
  if (input.id && !(await db.coffeeWeightProducts.get(input.id))) {
    throw new Error("البن غير موجود");
  }

  const coffee: StoredCoffeeWeightProduct = {
    id,
    name,
    category,
    pricePerKiloMinor,
    inventoryItemId: input.inventoryItemId,
    updatedAt: Date.now()
  };
  await db.coffeeWeightProducts.put(coffee);
  await logAudit(
    "product",
    `${input.id ? "عدّل" : "أضاف"} بن بالوزن «${name}» بسعر ${(pricePerKiloMinor / 100).toFixed(2)} / كجم`
  );
  await markLocalChange();
  return id;
}

export async function deleteCoffee(id: string, adminPin?: string): Promise<void> {
  await requireDeletePermission(adminPin, "حذف بن");
  const existing = await db.coffeeWeightProducts.get(id);
  await db.coffeeWeightProducts.delete(id);
  await logAudit("product", `حذف بن بالوزن «${existing?.name ?? id}»`);
  await markLocalChange();
}
