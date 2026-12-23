/**
 * Application Data Service Facade.
 *
 * Right now this exports an `IndexedDbDataAdapter` instance for local testing.
 * When Supabase is integrated later, create `SupabaseDataAdapter` implementing
 * `RecipioDataAdapter` and call `setDataAdapter(new SupabaseDataAdapter(...))`
 * (or swap the default instance below). No business logic changes required.
 */

import type { RecipioDataAdapter } from "./dataAdapter";
import { IndexedDbDataAdapter } from "./indexedDbAdapter";

let activeAdapter: RecipioDataAdapter = new IndexedDbDataAdapter();

/** Returns the active data adapter (IndexedDB today, Supabase later). */
export function getDataAdapter(): RecipioDataAdapter {
  return activeAdapter;
}

/** Replaces the active data adapter (useful for tests or future Supabase plug-in). */
export function setDataAdapter(adapter: RecipioDataAdapter): void {
  activeAdapter = adapter;
}

/** Convenience reference to the active adapter. */
export const storageService = {
  get adapter(): RecipioDataAdapter {
    return activeAdapter;
  },
  init: () => activeAdapter.init(),
  markInitialized: () => activeAdapter.markInitialized(),
  listPurchases: () => activeAdapter.listPurchases(),
  savePurchases: (items: Parameters<RecipioDataAdapter["savePurchases"]>[0]) =>
    activeAdapter.savePurchases(items),
  upsertPurchase: (item: Parameters<RecipioDataAdapter["upsertPurchase"]>[0]) =>
    activeAdapter.upsertPurchase(item),
  deletePurchase: (id: string) => activeAdapter.deletePurchase(id),
  deletePurchasesBulk: (ids: string[]) => activeAdapter.deletePurchasesBulk(ids),
  listNotifications: () => activeAdapter.listNotifications(),
  saveNotifications: (items: Parameters<RecipioDataAdapter["saveNotifications"]>[0]) =>
    activeAdapter.saveNotifications(items),
  listReminders: () => activeAdapter.listReminders(),
  saveReminders: (items: Parameters<RecipioDataAdapter["saveReminders"]>[0]) =>
    activeAdapter.saveReminders(items),
  getProfile: () => activeAdapter.getProfile(),
  saveProfile: (profile: Parameters<RecipioDataAdapter["saveProfile"]>[0]) =>
    activeAdapter.saveProfile(profile),
  getPreferences: () => activeAdapter.getPreferences(),
  savePreferences: (prefs: Parameters<RecipioDataAdapter["savePreferences"]>[0]) =>
    activeAdapter.savePreferences(prefs),
  getAuth: () => activeAdapter.getAuth(),
  saveAuth: (auth: Parameters<RecipioDataAdapter["saveAuth"]>[0]) => activeAdapter.saveAuth(auth),
  saveReceiptFile: (record: Parameters<RecipioDataAdapter["saveReceiptFile"]>[0]) =>
    activeAdapter.saveReceiptFile(record),
  getReceiptFile: (purchaseId: string) => activeAdapter.getReceiptFile(purchaseId),
  deleteReceiptFile: (purchaseId: string) => activeAdapter.deleteReceiptFile(purchaseId),
  clearAllData: () => activeAdapter.clearAllData(),
};
