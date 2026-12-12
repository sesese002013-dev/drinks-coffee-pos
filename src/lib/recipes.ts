import type { RecipeComponent, RequiredComponent } from "../features/sales/types";

function assertSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} يجب أن يكون عددًا صحيحًا آمنًا`);
  }
}

export function expandRecipe(
  components: RecipeComponent[],
  quantity: number
): RequiredComponent[] {
  assertSafeInteger(quantity, "الكمية");
  if (quantity < 0) {
    throw new Error("الكمية لا يمكن أن تكون سالبة");
  }

  return components.map((component) => {
    assertSafeInteger(component.quantity, `كمية ${component.name}`);
    if (component.quantity < 0) {
      throw new Error(`كمية ${component.name} لا يمكن أن تكون سالبة`);
    }

    const requiredQuantity = component.quantity * quantity;
    if (!Number.isSafeInteger(requiredQuantity)) {
      throw new Error(`الكمية المطلوبة من ${component.name} أكبر من الحد الآمن`);
    }

    return {
      ...component,
      quantity: requiredQuantity
    };
  });
}
