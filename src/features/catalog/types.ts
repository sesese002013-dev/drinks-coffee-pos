import type { BaseUnit } from "../../lib/units";
import type { CoffeeWeightProduct, DrinkProduct } from "../sales/types";

export interface InventoryItem {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  stockQuantity: number; // بالوحدة الأساسية
  lowStockLevel: number; // حد التنبيه بالوحدة الأساسية
  costPerUnitMinor?: number; // تكلفة الوحدة الأساسية بالقرش (لحساب ربحية المبيعات)
  updatedAt: number;
}

export interface StoredRecipeComponent {
  inventoryItemId: string;
  quantity: number; // بالوحدة الأساسية لمشروب واحد
}

export interface StoredDrinkProduct {
  id: string;
  name: string;
  category: string;
  priceMinor: number;
  recipe: StoredRecipeComponent[];
  updatedAt: number;
}

export interface StoredCoffeeWeightProduct {
  id: string;
  name: string;
  category: string;
  pricePerKiloMinor: number;
  inventoryItemId: string;
  updatedAt: number;
}

export interface Catalog {
  inventory: InventoryItem[];
  drinks: DrinkProduct[];
  coffees: CoffeeWeightProduct[];
}

export interface InventoryInput {
  id?: string;
  name: string;
  baseUnit: BaseUnit;
  stockQuantity: number;
  lowStockLevel: number;
  costPerUnitMinor?: number;
}

export interface DrinkInput {
  id?: string;
  name: string;
  category: string;
  priceMinor: number;
  recipe: StoredRecipeComponent[];
}

export interface CoffeeInput {
  id?: string;
  name: string;
  category: string;
  pricePerKiloMinor: number;
  inventoryItemId: string;
}
