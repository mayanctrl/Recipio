/**
 * Repository / Data-Service Abstraction Interface for Recipio.
 *
 * Why this layer exists:
 * Database integration (Supabase) is explicitly excluded right now.
 * By programming every page and business module against `RecipioDataAdapter`,
 * we can swap `IndexedDbDataAdapter` for a future `SupabaseDataAdapter` in ONE
 * line (`services/storageService.ts`) without rewriting OCR, extraction,
 * warranty calculations, reminder logic, or React UI components.
 */

import type {
  AppPreferences,
  AuthState,
  NotificationItem,
  Purchase,
  ReminderRecord,
  UserProfile,
} from "@/types/recipio";

export interface VaultBackupPayload {
  exportedAt: string;
  version: number;
  profile: UserProfile;
  preferences: AppPreferences;
  purchases: Purchase[];
  notifications: NotificationItem[];
  reminders?: ReminderRecord[];
}

export interface StoredReceiptFile {
  purchaseId: string;
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  savedAt: string;
}

export interface RecipioDataAdapter {
  readonly adapterName: string;

  /** Initializes underlying storage and reports whether this store was previously seeded. */
  init(): Promise<{ isInitialized: boolean }>;
  markInitialized(): Promise<void>;

  // Purchases
  listPurchases(): Promise<Purchase[]>;
  savePurchases(items: Purchase[]): Promise<void>;
  upsertPurchase(item: Purchase): Promise<void>;
  deletePurchase(id: string): Promise<void>;
  deletePurchasesBulk(ids: string[]): Promise<void>;

  // Notifications & Reminders
  listNotifications(): Promise<NotificationItem[]>;
  saveNotifications(items: NotificationItem[]): Promise<void>;
  listReminders(): Promise<ReminderRecord[]>;
  saveReminders(items: ReminderRecord[]): Promise<void>;

  // Profile, Preferences & Local Auth State (Supabase Auth replaces later)
  getProfile(): Promise<UserProfile | null>;
  saveProfile(profile: UserProfile): Promise<void>;
  getPreferences(): Promise<AppPreferences | null>;
  savePreferences(prefs: AppPreferences): Promise<void>;
  getAuth(): Promise<AuthState | null>;
  saveAuth(auth: AuthState): Promise<void>;

  // Binary Receipt Files (Supabase Storage replaces later)
  saveReceiptFile(record: StoredReceiptFile): Promise<void>;
  getReceiptFile(purchaseId: string): Promise<StoredReceiptFile | null>;
  deleteReceiptFile(purchaseId: string): Promise<void>;

  // Maintenance
  clearAllData(): Promise<void>;
}
