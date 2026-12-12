import Dexie, { type Table } from "dexie";
import type { StoreSettings } from "../features/settings/storeSettings";
import type {
  InventoryItem,
  StoredCoffeeWeightProduct,
  StoredDrinkProduct
} from "../features/catalog/types";
import type { Invoice } from "../features/invoices/types";
import type { User } from "../features/users/types";
import type { AuditEntry } from "../features/audit/types";

export interface StoredStoreSettings extends StoreSettings {
  id: string;
}

export interface AppMeta {
  id: string;
  value: string;
}

export class AppDatabase extends Dexie {
  storeSettings!: Table<StoredStoreSettings, string>;
  inventoryItems!: Table<InventoryItem, string>;
  drinkProducts!: Table<StoredDrinkProduct, string>;
  coffeeWeightProducts!: Table<StoredCoffeeWeightProduct, string>;
  invoices!: Table<Invoice, string>;
  users!: Table<User, string>;
  auditLog!: Table<AuditEntry, string>;
  appMeta!: Table<AppMeta, string>;

  constructor() {
    super("drinks-coffee-pos");
    this.version(1).stores({
      storeSettings: "id"
    });
    this.version(2).stores({
      storeSettings: "id",
      inventoryItems: "id, name",
      drinkProducts: "id, category",
      coffeeWeightProducts: "id, category",
      appMeta: "id"
    });
    this.version(3).stores({
      storeSettings: "id",
      inventoryItems: "id, name",
      drinkProducts: "id, category",
      coffeeWeightProducts: "id, category",
      invoices: "id, number, createdAt",
      appMeta: "id"
    });
    this.version(4).stores({
      storeSettings: "id",
      inventoryItems: "id, name",
      drinkProducts: "id, category",
      coffeeWeightProducts: "id, category",
      invoices: "id, number, createdAt",
      users: "id, username, role",
      appMeta: "id"
    });
    this.version(5).stores({
      storeSettings: "id",
      inventoryItems: "id, name",
      drinkProducts: "id, category",
      coffeeWeightProducts: "id, category",
      invoices: "id, number, createdAt",
      users: "id, username, role",
      auditLog: "id, createdAt, category",
      appMeta: "id"
    });
  }
}

export const DB_SCHEMA_VERSION = 5;

export const db = new AppDatabase();
