import { coffeePriceMinor } from "../../lib/money";
import { expandRecipe } from "../../lib/recipes";
import type {
  CartLine,
  CoffeeWeightCartLine,
  CoffeeWeightProduct,
  DrinkCartLine,
  DrinkProduct,
  RecipeComponent
} from "./types";

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} يجب أن يكون عددًا صحيحًا موجبًا`);
  }
}

function safeProduct(minorUnits: number, name: string): number {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new Error(`${name} غير صالح`);
  }
  return minorUnits;
}

function makeDrinkLine(product: DrinkProduct, quantity: number): DrinkCartLine {
  assertPositiveInteger(quantity, "الكمية");
  const unitPriceMinor = safeProduct(product.priceMinor, "سعر المشروب");
  const totalMinor = unitPriceMinor * quantity;

  if (!Number.isSafeInteger(totalMinor)) {
    throw new Error("إجمالي المشروب أكبر من الحد الآمن");
  }

  const recipePerUnit: RecipeComponent[] = product.recipe.map((component) => ({ ...component }));

  return {
    kind: "drink",
    lineId: `drink:${product.id}`,
    productId: product.id,
    name: product.name,
    quantity,
    unitPriceMinor,
    totalMinor,
    recipePerUnit,
    requiredComponents: expandRecipe(recipePerUnit, quantity)
  };
}

export function addDrinkToCart(
  cart: CartLine[],
  product: DrinkProduct,
  quantityToAdd = 1
): CartLine[] {
  assertPositiveInteger(quantityToAdd, "الكمية المضافة");
  const lineId = `drink:${product.id}`;
  const existingIndex = cart.findIndex((line) => line.lineId === lineId);

  if (existingIndex === -1) {
    return [...cart, makeDrinkLine(product, quantityToAdd)];
  }

  return cart.map((line, index) => {
    if (index !== existingIndex || line.kind !== "drink") return line;
    return makeDrinkLine(product, line.quantity + quantityToAdd);
  });
}

export function changeDrinkQuantity(
  cart: CartLine[],
  lineId: string,
  delta: number
): CartLine[] {
  if (!Number.isSafeInteger(delta)) throw new Error("فرق الكمية يجب أن يكون عددًا صحيحًا");
  const existing = cart.find((line): line is DrinkCartLine => line.lineId === lineId && line.kind === "drink");
  if (!existing) return cart;

  const nextQuantity = existing.quantity + delta;
  if (nextQuantity <= 0) return removeCartLine(cart, lineId);

  const recipe = existing.recipePerUnit;
  const priceProduct: DrinkProduct = {
    kind: "drink",
    id: existing.productId,
    name: existing.name,
    category: "",
    priceMinor: existing.unitPriceMinor,
    recipe
  };

  return cart.map((line) => (line.lineId === lineId ? makeDrinkLine(priceProduct, nextQuantity) : line));
}

export function addCoffeeWeightToCart(
  cart: CartLine[],
  product: CoffeeWeightProduct,
  weightGrams: number
): CartLine[] {
  assertPositiveInteger(weightGrams, "الوزن بالجرام");
  const pricePerKiloMinor = safeProduct(product.pricePerKiloMinor, "سعر الكيلو");
  const lineId = `coffee_weight:${product.id}`;
  const existingIndex = cart.findIndex((line) => line.lineId === lineId);
  const currentWeight = existingIndex === -1
    ? 0
    : (cart[existingIndex].kind === "coffee_weight"
      ? (cart[existingIndex] as CoffeeWeightCartLine).weightGrams
      : 0);
  const nextWeight = currentWeight + weightGrams;

  if (!Number.isSafeInteger(nextWeight)) throw new Error("وزن البن الإجمالي أكبر من الحد الآمن");

  const nextLine: CoffeeWeightCartLine = {
    kind: "coffee_weight",
    lineId,
    productId: product.id,
    name: product.name,
    inventoryItemId: product.inventoryItemId,
    weightGrams: nextWeight,
    pricePerKiloMinor,
    totalMinor: coffeePriceMinor(pricePerKiloMinor, nextWeight)
  };

  if (existingIndex === -1) return [...cart, nextLine];
  return cart.map((line, index) => (index === existingIndex ? nextLine : line));
}

export function removeCartLine(cart: CartLine[], lineId: string): CartLine[] {
  return cart.filter((line) => line.lineId !== lineId);
}

export function calculateCartTotal(cart: CartLine[]): number {
  const total = cart.reduce((sum, line) => sum + line.totalMinor, 0);
  if (!Number.isSafeInteger(total)) throw new Error("إجمالي السلة أكبر من الحد الآمن");
  return total;
}
