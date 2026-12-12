export const MINOR_UNITS_PER_MAJOR = 100;

// العملة الافتراضية للجديد أو المفقود: الجنيه المصري. يمكن تغييرها من الإعدادات وحفظها.
export const CURRENCY_CODE = "EGP";
export const CURRENCY_LABEL = "جنيه مصري";

export interface CurrencyOption { code: string; label: string }

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: "EGP", label: "جنيه مصري" },
  { code: "USD", label: "دولار أمريكي" },
  { code: "EUR", label: "يورو" },
  { code: "SAR", label: "ريال سعودي" },
  { code: "AED", label: "درهم إماراتي" },
  { code: "GBP", label: "جنيه إسترليني" },
  { code: "QAR", label: "ريال قطري" },
];

const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function normalizeCurrencyCode(currencyCode: string): string {
  return currencyCode.trim().toUpperCase();
}

export function isSupportedCurrency(currencyCode: string): boolean {
  if (typeof currencyCode !== "string") return false;
  const normalized = normalizeCurrencyCode(currencyCode);
  return CURRENCY_OPTIONS.some((option) => option.code === normalized);
}

function getMoneyFormatter(currencyCode: string): Intl.NumberFormat {
  const currency = normalizeCurrencyCode(currencyCode);
  if (!isSupportedCurrency(currency)) throw new Error("رمز العملة غير صالح");

  const cached = moneyFormatters.get(currency);
  if (cached) return cached;

  const formatter = new Intl.NumberFormat("ar", { style: "currency", currency });
  moneyFormatters.set(currency, formatter);
  return formatter;
}

function assertSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} يجب أن يكون عددًا صحيحًا آمنًا`);
  }
}

export function formatMoney(minorUnits: number, currencyCode = CURRENCY_CODE): string {
  assertSafeInteger(minorUnits, "المبلغ");
  return getMoneyFormatter(currencyCode).format(minorUnits / MINOR_UNITS_PER_MAJOR);
}

export function roundRatioHalfUp(numerator: number, denominator: number): number {
  assertSafeInteger(numerator, "البسط");
  assertSafeInteger(denominator, "المقام");

  if (numerator < 0 || denominator <= 0) {
    throw new Error("التقريب يتطلب بسطًا غير سالب ومقامًا موجبًا");
  }

  const quotient = Math.floor(numerator / denominator);
  const remainder = numerator % denominator;
  return quotient + (remainder * 2 >= denominator ? 1 : 0);
}

export function coffeePriceMinor(pricePerKiloMinor: number, grams: number): number {
  assertSafeInteger(pricePerKiloMinor, "سعر الكيلو");
  assertSafeInteger(grams, "الوزن");

  if (pricePerKiloMinor < 0 || grams < 0) {
    throw new Error("السعر والوزن لا يمكن أن يكونا سالبين");
  }

  const numerator = pricePerKiloMinor * grams;
  if (!Number.isSafeInteger(numerator)) {
    throw new Error("قيمة السعر أكبر من الحد الآمن للحساب");
  }

  return roundRatioHalfUp(numerator, 1000);
}
