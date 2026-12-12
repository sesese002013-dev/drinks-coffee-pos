import type { InventoryItem, StoredCoffeeWeightProduct, StoredDrinkProduct } from "./types";
import type { BaseUnit } from "../../lib/units";

interface SeedInventory {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  stockQuantity: number;
  lowStockLevel: number;
}

const seedInventory: SeedInventory[] = [
  { id: "coffee", name: "بن", baseUnit: "g", stockQuantity: 2000, lowStockLevel: 300 },
  { id: "sugar", name: "سكر", baseUnit: "g", stockQuantity: 1500, lowStockLevel: 250 },
  { id: "paper-cup", name: "كوب ورقي", baseUnit: "piece", stockQuantity: 240, lowStockLevel: 40 },
  { id: "tea", name: "شاي", baseUnit: "g", stockQuantity: 800, lowStockLevel: 150 },
  { id: "coffee-ethiopia", name: "بن إثيوبيا", baseUnit: "g", stockQuantity: 1200, lowStockLevel: 200 },
  { id: "coffee-turkish", name: "بن تركي", baseUnit: "g", stockQuantity: 1200, lowStockLevel: 200 },
  { id: "coffee-yemeni", name: "بن يمني", baseUnit: "g", stockQuantity: 900, lowStockLevel: 200 },
  { id: "coffee-blend", name: "بن مخلوط", baseUnit: "g", stockQuantity: 1500, lowStockLevel: 250 }
];

const seedDrinks: Omit<StoredDrinkProduct, "updatedAt">[] = [
  {
    id: "demo-coffee-plain",
    name: "قهوة سادة",
    category: "قهوة",
    priceMinor: 500,
    recipe: [
      { inventoryItemId: "coffee", quantity: 18 },
      { inventoryItemId: "paper-cup", quantity: 1 }
    ]
  },
  {
    id: "demo-coffee-sugar",
    name: "قهوة بسكر",
    category: "قهوة",
    priceMinor: 600,
    recipe: [
      { inventoryItemId: "coffee", quantity: 18 },
      { inventoryItemId: "sugar", quantity: 10 },
      { inventoryItemId: "paper-cup", quantity: 1 }
    ]
  },
  {
    id: "demo-coffee-extra-sugar",
    name: "قهوة سكر كثير",
    category: "قهوة",
    priceMinor: 650,
    recipe: [
      { inventoryItemId: "coffee", quantity: 18 },
      { inventoryItemId: "sugar", quantity: 18 },
      { inventoryItemId: "paper-cup", quantity: 1 }
    ]
  },
  {
    id: "demo-tea",
    name: "شاي",
    category: "شاي",
    priceMinor: 300,
    recipe: [
      { inventoryItemId: "tea", quantity: 3 },
      { inventoryItemId: "sugar", quantity: 8 },
      { inventoryItemId: "paper-cup", quantity: 1 }
    ]
  },
  {
    id: "demo-iced-coffee",
    name: "قهوة باردة",
    category: "بارد",
    priceMinor: 750,
    recipe: [
      { inventoryItemId: "coffee", quantity: 18 },
      { inventoryItemId: "sugar", quantity: 12 },
      { inventoryItemId: "paper-cup", quantity: 1 }
    ]
  }
];

const seedCoffees: Omit<StoredCoffeeWeightProduct, "updatedAt">[] = [
  { id: "demo-coffee-ethiopia", name: "بن إثيوبيا", category: "بن محمص فاتح", pricePerKiloMinor: 12000, inventoryItemId: "coffee-ethiopia" },
  { id: "demo-coffee-turkish", name: "بن تركي", category: "بن محمص داكن", pricePerKiloMinor: 10000, inventoryItemId: "coffee-turkish" },
  { id: "demo-coffee-yemeni", name: "بن يمني", category: "بن مختار", pricePerKiloMinor: 15000, inventoryItemId: "coffee-yemeni" },
  { id: "demo-coffee-blend", name: "بن مخلوط", category: "بن محمص فاتح", pricePerKiloMinor: 9000, inventoryItemId: "coffee-blend" }
];

export function buildSeedData(): {
  inventory: InventoryItem[];
  drinks: StoredDrinkProduct[];
  coffees: StoredCoffeeWeightProduct[];
} {
  const now = Date.now();
  return {
    inventory: seedInventory.map((item) => ({ ...item, updatedAt: now })),
    drinks: seedDrinks.map((drink) => ({ ...drink, recipe: drink.recipe.map((component) => ({ ...component })), updatedAt: now })),
    coffees: seedCoffees.map((coffee) => ({ ...coffee, updatedAt: now }))
  };
}
