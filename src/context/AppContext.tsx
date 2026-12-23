import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  INITIAL_NOTIFICATIONS,
  INITIAL_PREFERENCES,
  INITIAL_PURCHASES,
  INITIAL_USER_PROFILE,
} from "@/data/mockData";
import {
  browserNotificationProvider,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
} from "@/reminders/notificationProviders";
import {
  mergeRemindersIntoNotifications,
  setReminderStatus,
  syncReminders,
} from "@/reminders/reminderEngine";
import type { StoredReceiptFile, VaultBackupPayload } from "@/services/dataAdapter";
import { storageService } from "@/services/storageService";
import type {
  AppPreferences,
  AuthState,
  BrowserPermissionState,
  NotificationItem,
  Purchase,
  ReminderRecord,
  ReminderSchedule,
  ThemeMode,
  UserProfile,
} from "@/types/recipio";
import { formatLocalTimestamp, getTodayISODate } from "@/utils/dateUtils";
import { formatCurrency, formatDate, getReturnStatus, getWarrantyStatus } from "@/utils/format";

interface AppContextValue {
  purchases: Purchase[];
  notifications: NotificationItem[];
  reminders: ReminderRecord[];
  profile: UserProfile;
  preferences: AppPreferences;
  auth: AuthState;
  isHydrating: boolean;
  storageAdapterName: string;
  browserNotificationPermission: BrowserPermissionState;
  enableBrowserNotifications: () => Promise<BrowserPermissionState>;
  sendTestBrowserNotification: () => Promise<void>;
  globalSearch: string;
  setGlobalSearch: (value: string) => void;
  resolvedTheme: "light" | "dark";
  setTheme: (theme: ThemeMode) => void;
  updateProfile: (profile: UserProfile) => void;
  updatePreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
  updateReminderSchedule: (schedule: ReminderSchedule) => void;
  addPurchase: (purchase: Omit<Purchase, "id" | "createdAt">, sourceFile?: File) => Purchase;
  updatePurchase: (id: string, patch: Partial<Purchase>) => void;
  deletePurchase: (id: string) => void;
  deletePurchasesBulk: (ids: string[]) => void;
  getStoredReceiptFile: (purchaseId: string) => Promise<StoredReceiptFile | null>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => void;
  clearReadNotifications: () => void;
  completeReminder: (reminderId: string) => void;
  dismissReminder: (reminderId: string) => void;
  signIn: (email: string, keepSignedIn?: boolean) => void;
  signOut: () => void;
  deleteAccountReset: () => void;
  clearAllLocalData: () => void;
  restoreDemoData: () => void;
  exportPurchasesCsv: (subset?: Purchase[]) => void;
  exportVaultBackup: () => void;
  importVaultBackup: (jsonText: string) => boolean;
  downloadReceiptFile: (purchase: Purchase) => void;
  downloadAllReceipts: () => void;
  unreadCount: number;
  selectedPurchaseId: string | null;
  setSelectedPurchaseId: (id: string | null) => void;
  drawerMode: "view" | "edit";
  setDrawerMode: (mode: "view" | "edit") => void;
  openPurchaseDrawer: (id: string, mode?: "view" | "edit") => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function normalizePreferences(raw: AppPreferences | null): AppPreferences {
  if (!raw) return INITIAL_PREFERENCES;
  return {
    ...INITIAL_PREFERENCES,
    ...raw,
    notifications: {
      ...INITIAL_PREFERENCES.notifications,
      ...raw.notifications,
      browserNotifications: raw.notifications?.browserNotifications ?? false,
    },
    reminderSchedule: {
      ...INITIAL_PREFERENCES.reminderSchedule,
      ...raw.reminderSchedule,
    },
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [profile, setProfile] = useState<UserProfile>(INITIAL_USER_PROFILE);
  const [preferences, setPreferences] = useState<AppPreferences>(INITIAL_PREFERENCES);
  const [auth, setAuth] = useState<AuthState>({ isAuthenticated: true, keepSignedIn: true });
  const [isHydrating, setIsHydrating] = useState(true);
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<BrowserPermissionState>(() => getBrowserNotificationPermission());

  const [globalSearch, setGlobalSearch] = useState("");
  const [selectedPurchaseId, setSelectedPurchaseIdState] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<"view" | "edit">("view");
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false
  );

  // Guard so persistence effects only write AFTER initial IndexedDB hydration finishes
  const hydratedRef = useRef(false);
  const remindersRef = useRef<ReminderRecord[]>([]);
  remindersRef.current = reminders;

  // Hydrate all state from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        const { isInitialized } = await storageService.init();

        if (!isInitialized) {
          // Seed initial demo dataset once so fresh installs are immediately explorable.
          // After initialization, deleting or clearing data persists as genuine empty state.
          const seedPrefs = normalizePreferences(INITIAL_PREFERENCES);
          const synced = syncReminders(INITIAL_PURCHASES, [], seedPrefs, getTodayISODate());
          const mergedNotifs = mergeRemindersIntoNotifications(
            INITIAL_NOTIFICATIONS,
            synced.reminders
          );

          await Promise.all([
            storageService.savePurchases(INITIAL_PURCHASES),
            storageService.saveReminders(synced.reminders),
            storageService.saveNotifications(mergedNotifs),
            storageService.saveProfile(INITIAL_USER_PROFILE),
            storageService.savePreferences(seedPrefs),
            storageService.saveAuth({ isAuthenticated: true, keepSignedIn: true }),
            storageService.markInitialized(),
          ]);

          if (cancelled) return;
          setPurchases(INITIAL_PURCHASES);
          setReminders(synced.reminders);
          setNotifications(mergedNotifs);
          setProfile(INITIAL_USER_PROFILE);
          setPreferences(seedPrefs);
          setAuth({ isAuthenticated: true, keepSignedIn: true });
        } else {
          const [storedPurchases, storedNotifs, storedReminders, storedProfile, storedPrefs, storedAuth] =
            await Promise.all([
              storageService.listPurchases(),
              storageService.listNotifications(),
              storageService.listReminders(),
              storageService.getProfile(),
              storageService.getPreferences(),
              storageService.getAuth(),
            ]);

          const nextPrefs = normalizePreferences(storedPrefs);
          const synced = syncReminders(
            storedPurchases,
            storedReminders,
            nextPrefs,
            getTodayISODate()
          );
          const mergedNotifs = mergeRemindersIntoNotifications(storedNotifs, synced.reminders);

          if (cancelled) return;
          setPurchases(storedPurchases);
          setReminders(synced.reminders);
          setNotifications(mergedNotifs);
          setProfile(storedProfile ?? INITIAL_USER_PROFILE);
          setPreferences(nextPrefs);
          setAuth(storedAuth ?? { isAuthenticated: true, keepSignedIn: true });
        }
      } catch (err) {
        console.error("Failed to hydrate local IndexedDB storage:", err);
        if (!cancelled) {
          toast.error("Local storage warning", {
            description: "Using temporary in-memory storage for this session.",
          });
        }
      } finally {
        if (!cancelled) {
          hydratedRef.current = true;
          setIsHydrating(false);
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-sync deterministic reminders whenever purchases or reminder settings change
  useEffect(() => {
    if (!hydratedRef.current) return;

    const synced = syncReminders(purchases, remindersRef.current, preferences, getTodayISODate());

    // Prevent unnecessary state churn if nothing materially changed
    const prevKey = remindersRef.current
      .map((r) => `${r.id}:${r.status}:${r.daysRemaining}:${r.browserNotifiedAt ?? ""}`)
      .join("|");
    const nextKey = synced.reminders
      .map((r) => `${r.id}:${r.status}:${r.daysRemaining}:${r.browserNotifiedAt ?? ""}`)
      .join("|");

    if (prevKey !== nextKey) {
      setReminders(synced.reminders);
      setNotifications((prev) => mergeRemindersIntoNotifications(prev, synced.reminders));

      // Fire native Browser Notifications only for newly generated urgent reminders
      if (
        preferences.notifications.browserNotifications &&
        browserNotificationProvider.isAvailable() &&
        synced.newlyCreated.length > 0
      ) {
        const toNotify = synced.newlyCreated.filter(
          (r) => !r.browserNotifiedAt && r.status === "upcoming" && r.urgent
        );
        if (toNotify.length > 0) {
          void (async () => {
            const notifiedIds = new Set<string>();
            for (const rem of toNotify) {
              const res = await browserNotificationProvider.send(rem);
              if (res.delivered) notifiedIds.add(rem.id);
            }
            if (notifiedIds.size > 0) {
              const ts = new Date().toISOString();
              setReminders((curr) =>
                curr.map((r) => (notifiedIds.has(r.id) ? { ...r, browserNotifiedAt: ts } : r))
              );
            }
          })();
        }
      }
    }
  }, [purchases, preferences.notifications, preferences.reminderSchedule]);

  // Persist slices to IndexedDB cleanly after hydration
  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.savePurchases(purchases);
  }, [purchases]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.saveNotifications(notifications);
  }, [notifications]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.saveProfile(profile);
  }, [profile]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void storageService.saveAuth(auth);
  }, [auth]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const resolvedTheme: "light" | "dark" =
    preferences.theme === "system" ? (systemDark ? "dark" : "light") : preferences.theme;

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [resolvedTheme]);

  const setSelectedPurchaseId = (id: string | null) => {
    setSelectedPurchaseIdState(id);
    if (id === null) {
      setDrawerMode("view");
    }
  };

  const openPurchaseDrawer = (id: string, mode: "view" | "edit" = "view") => {
    setDrawerMode(mode);
    setSelectedPurchaseIdState(id);
  };

  const enableBrowserNotifications = useCallback(async (): Promise<BrowserPermissionState> => {
    const result = await requestBrowserNotificationPermission();
    setBrowserNotificationPermission(result);
    if (result === "granted") {
      setPreferences((prev) => ({
        ...prev,
        notifications: { ...prev.notifications, browserNotifications: true },
      }));
      toast.success("Browser notifications enabled", {
        description: "Alerts will appear while Recipio is open in your browser.",
      });
    } else if (result === "denied") {
      toast.error("Browser notifications blocked", {
        description: "Allow notifications for this site in your browser settings.",
      });
    } else if (result === "unsupported") {
      toast.info("Browser notifications unsupported", {
        description: "Your browser does not support the Web Notifications API.",
      });
    }
    return result;
  }, []);

  const sendTestBrowserNotification = useCallback(async () => {
    const perm = getBrowserNotificationPermission();
    setBrowserNotificationPermission(perm);
    if (perm !== "granted") {
      toast.info("Enable browser notifications first");
      return;
    }
    const testReminder: ReminderRecord = {
      id: `test-${Date.now()}`,
      purchaseId: "system",
      productName: "Recipio",
      category: "warranty",
      milestoneKey: "test",
      dueDate: getTodayISODate(),
      triggerDate: getTodayISODate(),
      daysRemaining: 0,
      status: "upcoming",
      title: "Recipio browser alerts are active",
      description: "Reminders will notify you here while Recipio is open.",
      urgent: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const res = await browserNotificationProvider.send(testReminder);
    if (res.delivered) {
      toast.success("Test notification sent");
    } else {
      toast.error("Could not send browser notification", { description: res.reason });
    }
  }, []);

  const setTheme = (theme: ThemeMode) => {
    setPreferences((prev) => ({ ...prev, theme }));
  };

  const updateProfile = (next: UserProfile) => {
    setProfile(next);
    toast.success("Profile updated", { description: "Your account details have been saved locally." });
  };

  const updatePreferences = (updater: (prev: AppPreferences) => AppPreferences) => {
    setPreferences((prev) => updater(prev));
  };

  const updateReminderSchedule = (schedule: ReminderSchedule) => {
    setPreferences((prev) => ({ ...prev, reminderSchedule: schedule }));
    toast.success("Reminder preferences saved", {
      description: "Reminders have been regenerated from your updated intervals.",
    });
  };

  const addPurchase = (
    input: Omit<Purchase, "id" | "createdAt">,
    sourceFile?: File
  ): Purchase => {
    const id = `pur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const created: Purchase = {
      ...input,
      id,
      hasStoredFile: Boolean(sourceFile),
      receiptMimeType: sourceFile?.type || input.receiptMimeType,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (sourceFile) {
      void storageService
        .saveReceiptFile({
          purchaseId: id,
          fileName: sourceFile.name,
          mimeType: sourceFile.type || "application/octet-stream",
          size: sourceFile.size,
          blob: sourceFile,
          savedAt: nowIso,
        })
        .catch(() => {
          toast.error("Receipt file attachment could not be persisted locally.");
        });
    }

    setPurchases((prev) => [created, ...prev]);

    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      title: "New receipt saved to Receipt Vault",
      description: `${created.productName} (${formatCurrency(
        created.amount,
        preferences.currency
      )}) from ${created.vendor} has been added.`,
      timestamp: formatLocalTimestamp(),
      category: "system",
      read: false,
      relatedPurchaseId: created.id,
      relatedProductName: created.productName,
      actionType: "view",
    };
    setNotifications((prev) => [newNotif, ...prev]);
    return created;
  };

  const updatePurchase = (id: string, patch: Partial<Purchase>) => {
    setPurchases((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item
      )
    );
    toast.success("Purchase updated", { description: "Changes saved to IndexedDB vault." });
  };

  const deletePurchase = (id: string) => {
    const target = purchases.find((p) => p.id === id);
    setPurchases((prev) => prev.filter((item) => item.id !== id));
    void storageService.deleteReceiptFile(id);
    if (selectedPurchaseId === id) setSelectedPurchaseId(null);
    toast.success("Receipt removed", {
      description: target ? `${target.productName} deleted from Receipt Vault.` : undefined,
    });
  };

  const deletePurchasesBulk = (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setPurchases((prev) => prev.filter((item) => !idSet.has(item.id)));
    ids.forEach((id) => void storageService.deleteReceiptFile(id));
    if (selectedPurchaseId && idSet.has(selectedPurchaseId)) {
      setSelectedPurchaseId(null);
    }
    toast.success(`${ids.length} receipt${ids.length === 1 ? "" : "s"} removed`, {
      description: "Selected records were deleted from Receipt Vault.",
    });
  };

  const getStoredReceiptFile = useCallback(async (purchaseId: string) => {
    return storageService.getReceiptFile(purchaseId);
  }, []);

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    toast.success("All caught up", { description: "All notifications marked as read." });
  };

  const completeReminder = (reminderId: string) => {
    const nextReminders = setReminderStatus(reminders, reminderId, "completed");
    setReminders(nextReminders);
    setNotifications((prev) => mergeRemindersIntoNotifications(prev, nextReminders));
    toast.success("Reminder marked completed");
  };

  const dismissReminder = (reminderId: string) => {
    const nextReminders = setReminderStatus(reminders, reminderId, "dismissed");
    setReminders(nextReminders);
    setNotifications((prev) => mergeRemindersIntoNotifications(prev, nextReminders));
    toast.success("Reminder dismissed");
  };

  const deleteNotification = (id: string) => {
    const target = notifications.find((n) => n.id === id);
    if (target?.isAutoReminder && target.reminderId) {
      dismissReminder(target.reminderId);
      return;
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    toast.success("Notification dismissed");
  };

  const clearReadNotifications = () => {
    const readSystem = notifications.filter((n) => n.read && !n.isAutoReminder);
    const readAutoReminderIds = new Set(
      notifications.filter((n) => n.read && n.isAutoReminder && n.reminderId).map((n) => n.reminderId!)
    );
    const total = readSystem.length + readAutoReminderIds.size;
    if (total === 0) return;

    const nextReminders = reminders.map((r) =>
      readAutoReminderIds.has(r.id)
        ? { ...r, status: "dismissed" as const, dismissedAt: new Date().toISOString() }
        : r
    );
    setReminders(nextReminders);
    setNotifications((prev) => {
      const remainingManual = prev.filter((n) => !n.isAutoReminder && !n.read);
      return mergeRemindersIntoNotifications(remainingManual, nextReminders);
    });
    toast.success(`Cleared ${total} read notification${total === 1 ? "" : "s"}`);
  };

  const signIn = (email: string, keepSignedIn = true) => {
    setProfile((prev) => ({ ...prev, email: email || prev.email }));
    setAuth({ isAuthenticated: true, keepSignedIn });
    toast.success("Welcome back to Recipio");
  };

  const signOut = () => {
    setAuth({ isAuthenticated: false, keepSignedIn: false });
    toast.info("Signed out of Recipio");
  };

  const clearAllLocalData = () => {
    void (async () => {
      await storageService.clearAllData();
      await storageService.saveProfile(profile);
      await storageService.savePreferences(preferences);
      await storageService.saveAuth({ isAuthenticated: true, keepSignedIn: auth.keepSignedIn });
      await storageService.markInitialized();
      setPurchases([]);
      setReminders([]);
      setNotifications([]);
      setSelectedPurchaseId(null);
      toast.success("All local receipts cleared", {
        description: "Dashboard, Vault, and Analytics are now showing empty states.",
      });
    })();
  };

  const deleteAccountReset = () => {
    void (async () => {
      await storageService.clearAllData();
      setPurchases([]);
      setReminders([]);
      setNotifications([]);
      setProfile(INITIAL_USER_PROFILE);
      setPreferences(INITIAL_PREFERENCES);
      setAuth({ isAuthenticated: false, keepSignedIn: false });
      toast.success("Local account data cleared");
    })();
  };

  const restoreDemoData = () => {
    void (async () => {
      const seedPrefs = normalizePreferences(INITIAL_PREFERENCES);
      const synced = syncReminders(INITIAL_PURCHASES, [], seedPrefs, getTodayISODate());
      const mergedNotifs = mergeRemindersIntoNotifications(INITIAL_NOTIFICATIONS, synced.reminders);
      await storageService.clearAllData();
      await Promise.all([
        storageService.savePurchases(INITIAL_PURCHASES),
        storageService.saveReminders(synced.reminders),
        storageService.saveNotifications(mergedNotifs),
        storageService.saveProfile(INITIAL_USER_PROFILE),
        storageService.savePreferences(seedPrefs),
        storageService.saveAuth({ isAuthenticated: true, keepSignedIn: true }),
        storageService.markInitialized(),
      ]);
      setPurchases(INITIAL_PURCHASES);
      setReminders(synced.reminders);
      setNotifications(mergedNotifs);
      setProfile(INITIAL_USER_PROFILE);
      setPreferences(seedPrefs);
      setAuth({ isAuthenticated: true, keepSignedIn: true });
      toast.success("Demo data restored", {
        description: "Sample purchases and computed reminders are back.",
      });
    })();
  };

  const exportPurchasesCsv = (subset?: Purchase[]) => {
    const list = subset ?? purchases;
    const headers = [
      "Product Name",
      "Vendor",
      "Invoice Number",
      "Purchase Date",
      "Amount (Base INR)",
      "Original Currency",
      "Original Amount",
      "Category",
      "Warranty Provider",
      "Warranty Duration (Months)",
      "Warranty Start Date",
      "Warranty Expiry Date",
      "Warranty Status",
      "Return Deadline",
      "Return Status",
    ];
    const rows = list.map((p) => [
      `"${p.productName.replace(/"/g, '""')}"`,
      `"${p.vendor.replace(/"/g, '""')}"`,
      `"${p.invoiceNumber.replace(/"/g, '""')}"`,
      p.purchaseDate,
      String(p.amount),
      p.currency ?? "INR",
      String(p.originalAmount ?? p.amount),
      p.category,
      `"${(p.warrantyProvider ?? "").replace(/"/g, '""')}"`,
      String(p.warrantyDurationMonths),
      p.warrantyStartDate || "N/A",
      p.warrantyExpiryDate || "N/A",
      getWarrantyStatus(p),
      p.returnDeadline || "N/A",
      getReturnStatus(p),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recipio-purchases-${getTodayISODate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exported", { description: `${list.length} purchase records exported.` });
  };

  const exportVaultBackup = () => {
    const payload: VaultBackupPayload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      profile,
      preferences,
      purchases,
      notifications,
      reminders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recipio-vault-backup-${getTodayISODate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Vault backup exported", {
      description: `${purchases.length} purchases and ${reminders.length} reminders saved as JSON.`,
    });
  };

  const importVaultBackup = (jsonText: string): boolean => {
    try {
      const parsed = JSON.parse(jsonText) as Partial<VaultBackupPayload>;
      if (!parsed || !Array.isArray(parsed.purchases)) {
        toast.error("Invalid backup file", {
          description: "The selected JSON file does not contain valid Recipio purchases.",
        });
        return false;
      }
      setPurchases(parsed.purchases);
      if (Array.isArray(parsed.reminders)) setReminders(parsed.reminders);
      if (Array.isArray(parsed.notifications)) setNotifications(parsed.notifications);
      if (parsed.profile?.fullName && parsed.profile?.email) setProfile(parsed.profile);
      if (parsed.preferences?.theme) setPreferences(normalizePreferences(parsed.preferences));
      toast.success("Vault backup imported", {
        description: `Loaded ${parsed.purchases.length} purchase records into IndexedDB.`,
      });
      return true;
    } catch {
      toast.error("Could not parse backup file");
      return false;
    }
  };

  const downloadReceiptFile = (purchase: Purchase) => {
    void (async () => {
      // Download the real stored image/PDF Blob if persisted in IndexedDB
      if (purchase.hasStoredFile) {
        const stored = await storageService.getReceiptFile(purchase.id);
        if (stored?.blob) {
          const url = URL.createObjectURL(stored.blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = stored.fileName || purchase.receiptFileName;
          a.click();
          URL.revokeObjectURL(url);
          toast.success("Original receipt downloaded", { description: stored.fileName });
          return;
        }
      }

      // Fallback summary for records without an attached original binary file
      const content = [
        "RECIPIO — PURCHASE LEDGER SUMMARY",
        "Every Purchase. Always Protected.",
        "----------------------------------------",
        `Product:          ${purchase.productName}`,
        `Vendor:           ${purchase.vendor}`,
        `Invoice Number:   ${purchase.invoiceNumber || "N/A"}`,
        `Purchase Date:    ${formatDate(purchase.purchaseDate, preferences.dateFormat)}`,
        `Amount Paid:      ${formatCurrency(purchase.amount, preferences.currency)}`,
        `Category:         ${purchase.category}`,
        `Warranty:         ${
          purchase.warrantyDurationMonths > 0
            ? `${purchase.warrantyDurationMonths} Months (Expires ${formatDate(
                purchase.warrantyExpiryDate,
                preferences.dateFormat
              )})`
            : "No warranty recorded"
        }`,
        `Return Deadline:  ${
          purchase.returnDeadline
            ? formatDate(purchase.returnDeadline, preferences.dateFormat)
            : "N/A"
        }`,
        `Original File:    ${purchase.receiptFileName} (${purchase.receiptFileSize})`,
        purchase.rawOcrText ? `\n--- EXTRACTED OCR TEXT ---\n${purchase.rawOcrText}` : "",
        "----------------------------------------",
        "Stored locally via IndexedDB (Recipio)",
      ]
        .filter(Boolean)
        .join("\n");

      const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${purchase.invoiceNumber || purchase.id}-receipt.txt`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Receipt summary downloaded", { description: purchase.receiptFileName });
    })();
  };

  const downloadAllReceipts = () => {
    const archiveSummary = purchases
      .map(
        (p, idx) =>
          `${idx + 1}. ${p.productName} | ${p.vendor} | ${p.invoiceNumber || "N/A"} | ${formatCurrency(
            p.amount,
            preferences.currency
          )} | File: ${p.receiptFileName}`
      )
      .join("\n");
    const blob = new Blob(
      [`RECIPIO VAULT ARCHIVE (${purchases.length} RECEIPTS)\n\n${archiveSummary}`],
      { type: "text/plain;charset=utf-8;" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recipio-vault-archive.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Receipt archive downloaded", {
      description: `${purchases.length} receipts bundled.`,
    });
  };

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const value: AppContextValue = {
    purchases,
    notifications,
    reminders,
    profile,
    preferences,
    auth,
    isHydrating,
    storageAdapterName: storageService.adapter.adapterName,
    browserNotificationPermission,
    enableBrowserNotifications,
    sendTestBrowserNotification,
    globalSearch,
    setGlobalSearch,
    resolvedTheme,
    setTheme,
    updateProfile,
    updatePreferences,
    updateReminderSchedule,
    addPurchase,
    updatePurchase,
    deletePurchase,
    deletePurchasesBulk,
    getStoredReceiptFile,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    completeReminder,
    dismissReminder,
    signIn,
    signOut,
    deleteAccountReset,
    clearAllLocalData,
    restoreDemoData,
    exportPurchasesCsv,
    exportVaultBackup,
    importVaultBackup,
    downloadReceiptFile,
    downloadAllReceipts,
    unreadCount,
    selectedPurchaseId,
    setSelectedPurchaseId,
    drawerMode,
    setDrawerMode,
    openPurchaseDrawer,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
