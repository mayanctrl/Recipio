/**
 * IndexedDB Local Persistence Adapter for Recipio.
 *
 * Database: `recipio_local_db` (v1)
 * Object Stores:
 * - `purchases`      (keyPath: "id")
 * - `notifications`  (keyPath: "id")
 * - `reminders`      (keyPath: "id")
 * - `receipt_files`  (keyPath: "purchaseId") — stores real image/PDF Blobs locally!
 * - `kv`             (keyPath: "key") — profile, preferences, auth, initialization flag
 *
 * Features:
 * - Zero external dependencies (clean native IndexedDB promise wrappers).
 * - One-time automatic migration from legacy `localStorage` keys if found.
 * - Safe in-memory fallback if IndexedDB is blocked (e.g., restricted sandbox/private mode).
 */

import type {
  AppPreferences,
  AuthState,
  NotificationItem,
  Purchase,
  ReminderRecord,
  UserProfile,
} from "@/types/recipio";
import type { RecipioDataAdapter, StoredReceiptFile } from "./dataAdapter";

const DB_NAME = "recipio_local_db";
const DB_VERSION = 1;

const STORES = {
  PURCHASES: "purchases",
  NOTIFICATIONS: "notifications",
  REMINDERS: "reminders",
  RECEIPT_FILES: "receipt_files",
  KV: "kv",
} as const;

const KV_KEYS = {
  INITIALIZED: "meta_initialized_v1",
  MIGRATED_FROM_LS: "meta_migrated_ls_v1",
  PROFILE: "profile_v1",
  PREFERENCES: "preferences_v1",
  AUTH: "auth_v1",
} as const;

// Legacy localStorage keys from the initial frontend prototype
const LEGACY_LS_KEYS = {
  PURCHASES: "recipio_purchases_v1",
  NOTIFICATIONS: "recipio_notifications_v1",
  PROFILE: "recipio_profile_v1",
  PREFERENCES: "recipio_preferences_v1",
  AUTH: "recipio_auth_v1",
} as const;

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

function readLegacyLS<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export class IndexedDbDataAdapter implements RecipioDataAdapter {
  public readonly adapterName = "IndexedDB (local development adapter)";

  private dbPromise: Promise<IDBDatabase> | null = null;
  private memoryFallback = false;

  // In-memory backup used ONLY if IndexedDB is completely unavailable
  private memPurchases: Purchase[] = [];
  private memNotifications: NotificationItem[] = [];
  private memReminders: ReminderRecord[] = [];
  private memFiles = new Map<string, StoredReceiptFile>();
  private memKv = new Map<string, unknown>();

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    if (typeof indexedDB === "undefined") {
      this.memoryFallback = true;
      return Promise.reject(new Error("IndexedDB is not available in this environment."));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORES.PURCHASES)) {
            db.createObjectStore(STORES.PURCHASES, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.NOTIFICATIONS)) {
            db.createObjectStore(STORES.NOTIFICATIONS, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.REMINDERS)) {
            db.createObjectStore(STORES.REMINDERS, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.RECEIPT_FILES)) {
            db.createObjectStore(STORES.RECEIPT_FILES, { keyPath: "purchaseId" });
          }
          if (!db.objectStoreNames.contains(STORES.KV)) {
            db.createObjectStore(STORES.KV, { keyPath: "key" });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.memoryFallback = true;
          reject(request.error ?? new Error("Failed to open IndexedDB."));
        };
      } catch (err) {
        this.memoryFallback = true;
        reject(err);
      }
    });

    return this.dbPromise;
  }

  private async getKv<T>(key: string): Promise<T | null> {
    if (this.memoryFallback) {
      return (this.memKv.get(key) as T | undefined) ?? null;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.KV, "readonly");
    const row = (await requestToPromise(tx.objectStore(STORES.KV).get(key))) as
      | { key: string; value: T }
      | undefined;
    return row ? row.value : null;
  }

  private async setKv<T>(key: string, value: T): Promise<void> {
    if (this.memoryFallback) {
      this.memKv.set(key, value);
      return;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.KV, "readwrite");
    tx.objectStore(STORES.KV).put({ key, value });
    await txDone(tx);
  }

  private async replaceStore<T extends { id: string }>(storeName: string, items: T[]): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    await txDone(tx);
  }

  private async getAllFromStore<T>(storeName: string): Promise<T[]> {
    const db = await this.openDb();
    const tx = db.transaction(storeName, "readonly");
    const items = (await requestToPromise(tx.objectStore(storeName).getAll())) as T[];
    return Array.isArray(items) ? items : [];
  }

  public async init(): Promise<{ isInitialized: boolean }> {
    try {
      await this.openDb();
    } catch {
      return { isInitialized: Boolean(this.memKv.get(KV_KEYS.INITIALIZED)) };
    }

    const alreadyInit = await this.getKv<boolean>(KV_KEYS.INITIALIZED);
    if (alreadyInit) {
      return { isInitialized: true };
    }

    // One-time migration from legacy localStorage prototype data if present
    const migrated = await this.getKv<boolean>(KV_KEYS.MIGRATED_FROM_LS);
    if (!migrated) {
      const legacyPurchases = readLegacyLS<Purchase[]>(LEGACY_LS_KEYS.PURCHASES);
      const legacyNotifs = readLegacyLS<NotificationItem[]>(LEGACY_LS_KEYS.NOTIFICATIONS);
      const legacyProfile = readLegacyLS<UserProfile>(LEGACY_LS_KEYS.PROFILE);
      const legacyPrefs = readLegacyLS<AppPreferences>(LEGACY_LS_KEYS.PREFERENCES);
      const legacyAuth = readLegacyLS<AuthState>(LEGACY_LS_KEYS.AUTH);

      const hasLegacyData = Boolean(
        legacyPurchases || legacyNotifs || legacyProfile || legacyPrefs || legacyAuth
      );

      if (hasLegacyData) {
        if (Array.isArray(legacyPurchases)) await this.savePurchases(legacyPurchases);
        if (Array.isArray(legacyNotifs)) await this.saveNotifications(legacyNotifs);
        if (legacyProfile) await this.saveProfile(legacyProfile);
        if (legacyPrefs) await this.savePreferences(legacyPrefs);
        if (legacyAuth) await this.saveAuth(legacyAuth);
        await this.setKv(KV_KEYS.MIGRATED_FROM_LS, true);
        await this.setKv(KV_KEYS.INITIALIZED, true);
        return { isInitialized: true };
      }

      await this.setKv(KV_KEYS.MIGRATED_FROM_LS, true);
    }

    return { isInitialized: false };
  }

  public async markInitialized(): Promise<void> {
    await this.setKv(KV_KEYS.INITIALIZED, true);
  }

  public async listPurchases(): Promise<Purchase[]> {
    if (this.memoryFallback) return [...this.memPurchases];
    const items = await this.getAllFromStore<Purchase>(STORES.PURCHASES);
    return items.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }

  public async savePurchases(items: Purchase[]): Promise<void> {
    if (this.memoryFallback) {
      this.memPurchases = [...items];
      return;
    }
    await this.replaceStore(STORES.PURCHASES, items);
  }

  public async upsertPurchase(item: Purchase): Promise<void> {
    if (this.memoryFallback) {
      const idx = this.memPurchases.findIndex((p) => p.id === item.id);
      if (idx >= 0) this.memPurchases[idx] = item;
      else this.memPurchases.unshift(item);
      return;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.PURCHASES, "readwrite");
    tx.objectStore(STORES.PURCHASES).put(item);
    await txDone(tx);
  }

  public async deletePurchase(id: string): Promise<void> {
    await this.deletePurchasesBulk([id]);
  }

  public async deletePurchasesBulk(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    if (this.memoryFallback) {
      const idSet = new Set(ids);
      this.memPurchases = this.memPurchases.filter((p) => !idSet.has(p.id));
      ids.forEach((id) => this.memFiles.delete(id));
      return;
    }
    const db = await this.openDb();
    const tx = db.transaction([STORES.PURCHASES, STORES.RECEIPT_FILES], "readwrite");
    const purchasesStore = tx.objectStore(STORES.PURCHASES);
    const filesStore = tx.objectStore(STORES.RECEIPT_FILES);
    for (const id of ids) {
      purchasesStore.delete(id);
      filesStore.delete(id);
    }
    await txDone(tx);
  }

  public async listNotifications(): Promise<NotificationItem[]> {
    if (this.memoryFallback) return [...this.memNotifications];
    return this.getAllFromStore<NotificationItem>(STORES.NOTIFICATIONS);
  }

  public async saveNotifications(items: NotificationItem[]): Promise<void> {
    if (this.memoryFallback) {
      this.memNotifications = [...items];
      return;
    }
    await this.replaceStore(STORES.NOTIFICATIONS, items);
  }

  public async listReminders(): Promise<ReminderRecord[]> {
    if (this.memoryFallback) return [...this.memReminders];
    return this.getAllFromStore<ReminderRecord>(STORES.REMINDERS);
  }

  public async saveReminders(items: ReminderRecord[]): Promise<void> {
    if (this.memoryFallback) {
      this.memReminders = [...items];
      return;
    }
    await this.replaceStore(STORES.REMINDERS, items);
  }

  public async getProfile(): Promise<UserProfile | null> {
    return this.getKv<UserProfile>(KV_KEYS.PROFILE);
  }

  public async saveProfile(profile: UserProfile): Promise<void> {
    await this.setKv(KV_KEYS.PROFILE, profile);
  }

  public async getPreferences(): Promise<AppPreferences | null> {
    return this.getKv<AppPreferences>(KV_KEYS.PREFERENCES);
  }

  public async savePreferences(prefs: AppPreferences): Promise<void> {
    await this.setKv(KV_KEYS.PREFERENCES, prefs);
  }

  public async getAuth(): Promise<AuthState | null> {
    return this.getKv<AuthState>(KV_KEYS.AUTH);
  }

  public async saveAuth(auth: AuthState): Promise<void> {
    await this.setKv(KV_KEYS.AUTH, auth);
  }

  public async saveReceiptFile(record: StoredReceiptFile): Promise<void> {
    if (this.memoryFallback) {
      this.memFiles.set(record.purchaseId, record);
      return;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.RECEIPT_FILES, "readwrite");
    tx.objectStore(STORES.RECEIPT_FILES).put(record);
    await txDone(tx);
  }

  public async getReceiptFile(purchaseId: string): Promise<StoredReceiptFile | null> {
    if (this.memoryFallback) {
      return this.memFiles.get(purchaseId) ?? null;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.RECEIPT_FILES, "readonly");
    const row = (await requestToPromise(
      tx.objectStore(STORES.RECEIPT_FILES).get(purchaseId)
    )) as StoredReceiptFile | undefined;
    return row ?? null;
  }

  public async deleteReceiptFile(purchaseId: string): Promise<void> {
    if (this.memoryFallback) {
      this.memFiles.delete(purchaseId);
      return;
    }
    const db = await this.openDb();
    const tx = db.transaction(STORES.RECEIPT_FILES, "readwrite");
    tx.objectStore(STORES.RECEIPT_FILES).delete(purchaseId);
    await txDone(tx);
  }

  public async clearAllData(): Promise<void> {
    // Also clear legacy localStorage keys so deleted/cleared data never resurrects
    try {
      Object.values(LEGACY_LS_KEYS).forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }

    if (this.memoryFallback) {
      this.memPurchases = [];
      this.memNotifications = [];
      this.memReminders = [];
      this.memFiles.clear();
      this.memKv.clear();
      return;
    }

    const db = await this.openDb();
    const storeNames = [
      STORES.PURCHASES,
      STORES.NOTIFICATIONS,
      STORES.REMINDERS,
      STORES.RECEIPT_FILES,
      STORES.KV,
    ];
    const tx = db.transaction(storeNames, "readwrite");
    for (const name of storeNames) {
      tx.objectStore(name).clear();
    }
    await txDone(tx);
  }
}
