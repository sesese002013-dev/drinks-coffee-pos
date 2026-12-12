export interface RecipeComponent {
  inventoryItemId: string;
  name: string;
  quantity: number; // وحدة أساس لكل مشروب واحد
  unit: string;
}

export type RequiredComponent = RecipeComponent;

export interface DrinkProduct {
  kind: "drink";
  id: string;
  name: string;
  category: string;
  priceMinor: number;
  recipe: RecipeComponent[];
}

export interface CoffeeWeightProduct {
  kind: "coffee_weight";
  id: string;
  name: string;
  category: string;
  pricePerKiloMinor: number;
  inventoryItemId: string;
}

export type SaleProduct = DrinkProduct | CoffeeWeightProduct;

export interface DrinkCartLine {
  kind: "drink";
  lineId: string;
  productId: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
  totalMinor: number;
  recipePerUnit: RecipeComponent[];
  requiredComponents: RequiredComponent[];
}

export interface CoffeeWeightCartLine {
  kind: "coffee_weight";
  lineId: string;
  productId: string;
  name: string;
  inventoryItemId: string;
  weightGrams: number;
  pricePerKiloMinor: number;
  totalMinor: number;
}

export type CartLine = DrinkCartLine | CoffeeWeightCartLine;
