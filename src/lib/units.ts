export type BaseUnit = "g" | "ml" | "piece";

export const BASE_UNITS: { value: BaseUnit; label: string }[] = [
  { value: "g", label: "جرام" },
  { value: "ml", label: "مل" },
  { value: "piece", label: "قطعة" }
];

const UNIT_LABELS: Record<string, string> = {
  g: "جرام",
  kg: "كيلوجرام",
  ml: "مل",
  l: "لتر",
  piece: "قطعة",
  pieces: "قطعة"
};

export function isBaseUnit(value: string): value is BaseUnit {
  return value === "g" || value === "ml" || value === "piece";
}

export function unitLabel(unit: string): string {
  return UNIT_LABELS[unit] ?? unit;
}

export function formatQuantity(quantity: number, unit: string): string {
  return `${new Intl.NumberFormat("ar-u-nu-latn").format(quantity)} ${unitLabel(unit)}`;
}
