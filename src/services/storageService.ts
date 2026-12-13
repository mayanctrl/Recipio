import {
  INITIAL_NOTIFICATIONS,
  INITIAL_PREFERENCES,
  INITIAL_PURCHASES,
  INITIAL_USER_PROFILE,
} from "@/data/mockData";
import type { AppPreferences, AuthState, NotificationItem, Purchase, UserProfile } from "@/types/recipio";

const KEYS = {
  PURCHASES: "recipio_purchases_v1",
  NOTIFICATIONS: "recipio_notifications_v1",
  PROFILE: "recipio_profile_v1",
  PREFERENCES: "recipio_preferences_v1",
  AUTH: "recipio_auth_v1",
} as const;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export const storageService = {
  getPurchases: (): Purchase[] => readJSON(KEYS.PURCHASES, INITIAL_PURCHASES),
  savePurchases: (items: Purchase[]): void => writeJSON(KEYS.PURCHASES, items),

  getNotifications: (): NotificationItem[] => readJSON(KEYS.NOTIFICATIONS, INITIAL_NOTIFICATIONS),
  saveNotifications: (items: NotificationItem[]): void => writeJSON(KEYS.NOTIFICATIONS, items),

  getProfile: (): UserProfile => readJSON(KEYS.PROFILE, INITIAL_USER_PROFILE),
  saveProfile: (profile: UserProfile): void => writeJSON(KEYS.PROFILE, profile),

  getPreferences: (): AppPreferences => readJSON(KEYS.PREFERENCES, INITIAL_PREFERENCES),
  savePreferences: (prefs: AppPreferences): void => writeJSON(KEYS.PREFERENCES, prefs),

  getAuth: (): AuthState => readJSON(KEYS.AUTH, { isAuthenticated: true, keepSignedIn: true }),
  saveAuth: (auth: AuthState): void => writeJSON(KEYS.AUTH, auth),

  resetDemo: (): void => {
    try {
      Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  },
};
