import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { toast } from "sonner";
import {
  browserNotificationProvider,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
} from "@/reminders/notificationProviders";
import { mergeRemindersIntoNotifications, syncReminders } from "@/reminders/reminderEngine";
import { authService } from "@/services/supabase/authService";
import { categoryService } from "@/services/supabase/categoryService";
import { notificationService } from "@/services/supabase/notificationService";
import { receiptService } from "@/services/supabase/receiptService";
import { reminderService, type CreateReminderInput } from "@/services/supabase/reminderService";
import { settingsService, DEFAULT_NEW_USER_PREFERENCES } from "@/services/supabase/settingsService";
import { storageBucketService } from "@/services/supabase/storageBucketService";
import type {
  AppPreferences,
  AuthState,
  BrowserPermissionState,
  CategoryRecord,
  NotificationItem,
  Purchase,
  ReminderRecord,
  ReminderSchedule,
  ThemeMode,
  UserProfile,
} from "@/types/recipio";
import { getTodayISODate } from "@/utils/dateUtils";
import { formatCurrency, formatDate, getReturnStatus, getWarrantyStatus } from "@/utils/format";

const DEFAULT_PREFERENCES: AppPreferences = DEFAULT_NEW_USER_PREFERENCES;

const THEME_CACHE_KEY = "recipio_ui_theme";

function readCachedTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_CACHE_KEY);
    if (val === "dark" || val === "light" || val === "system") return val;
  } catch {
    // ignore
  }
  return DEFAULT_NEW_USER_PREFERENCES.theme;
}

interface AppContextValue {
  userId: string | null;
  purchases: Purchase[];
  categories: CategoryRecord[];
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
  updateProfile: (profile: UserProfile) => Promise<void>;
  updatePreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
  updateReminderSchedule: (schedule: ReminderSchedule) => Promise<void>;
  createCategory: (name: string) => Promise<CategoryRecord | null>;
  deleteCategory: (categoryId: string) => Promise<void>;
  addPurchase: (
    purchase: Omit<Purchase, "id" | "createdAt">,
    sourceFile?: File
  ) => Promise<Purchase>;
  updatePurchase: (id: string, patch: Partial<Purchase>) => Promise<void>;
  deletePurchase: (id: string) => Promise<void>;
  deletePurchasesBulk: (ids: string[]) => Promise<void>;
  getSignedReceiptUrl: (objectPath: string) => Promise<string | null>;
  createReminder: (input: CreateReminderInput) => Promise<void>;
  updateReminder: (
    reminderId: string,
    patch: { title?: string; description?: string; scheduledAt?: string }
  ) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearReadNotifications: () => Promise<void>;
  completeReminder: (reminderId: string) => Promise<void>;
  dismissReminder: (reminderId: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (
    email: string,
    password: string,
    fullName: string
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  updateUserPassword: (newPassword: string) => Promise<void>;
  refreshData: () => Promise<void>;
  exportPurchasesCsv: (subset?: Purchase[]) => void;
  exportVaultBackup: () => void;
  downloadReceiptFile: (purchase: Purchase) => Promise<void>;
  downloadAllReceipts: () => void;
  unreadCount: number;
  selectedPurchaseId: string | null;
  setSelectedPurchaseId: (id: string | null) => void;
  drawerMode: "view" | "edit";
  setDrawerMode: (mode: "view" | "edit") => void;
  openPurchaseDrawer: (id: string, mode?: "view" | "edit") => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [dbNotifications, setDbNotifications] = useState<NotificationItem[]>([]);
  const [dbReminders, setDbReminders] = useState<ReminderRecord[]>([]);
  const [profile, setProfile] = useState<UserProfile>({ fullName: "", email: "" });
  const [preferences, setPreferences] = useState<AppPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    theme: readCachedTheme(),
  }));
  const [isHydrating, setIsHydrating] = useState(true);
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<BrowserPermissionState>(() => getBrowserNotificationPermission());

  const [globalSearch, setGlobalSearch] = useState("");
  const [selectedPurchaseId, setSelectedPurchaseIdState] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<"view" | "edit">("view");
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false
  );

  const activeUserIdRef = useRef<string | null>(null);
  const inFlightWorkspaceLoadRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const userId = session?.user?.id ?? null;

  const loadUserWorkspace = useCallback((activeSession: Session): Promise<void> => {
    const uid = activeSession.user.id;
    const email = activeSession.user.email ?? "";

    // Deduplicate concurrent workspace loads (e.g. initAuth + INITIAL_SESSION + signInWithPassword)
    if (inFlightWorkspaceLoadRef.current?.userId === uid) {
      return inFlightWorkspaceLoadRef.current.promise;
    }

    activeUserIdRef.current = uid;

    const promise = (async () => {
      const [loadedProfile, loadedPrefs, loadedCategories] = await Promise.all([
        settingsService.getProfile(uid, email),
        settingsService.getSettings(uid),
        categoryService.ensureDefaultCategories(uid),
      ]);

      const loadedPurchases = await receiptService.listPurchases(uid, loadedCategories);
      const [loadedReminders, loadedNotifications] = await Promise.all([
        reminderService.listReminders(uid, loadedPurchases),
        notificationService.listNotifications(uid),
      ]);

      if (activeUserIdRef.current !== uid) return;

      setProfile(loadedProfile);
      setPreferences(loadedPrefs);
      setCategories(loadedCategories);
      setPurchases(loadedPurchases);
      setDbReminders(loadedReminders);
      setDbNotifications(loadedNotifications);
    })().finally(() => {
      if (inFlightWorkspaceLoadRef.current?.userId === uid) {
        inFlightWorkspaceLoadRef.current = null;
      }
    });

    inFlightWorkspaceLoadRef.current = { userId: uid, promise };
    return promise;
  }, []);

  const clearInMemoryWorkspace = useCallback(() => {
    activeUserIdRef.current = null;
    inFlightWorkspaceLoadRef.current = null;
    setPurchases([]);
    setCategories([]);
    setDbNotifications([]);
    setDbReminders([]);
    setProfile({ fullName: "", email: "" });
    setSelectedPurchaseIdState(null);
  }, []);

  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      try {
        const currentSession = await authService.getSession();
        if (!mounted) return;
        setSession(currentSession);
        if (currentSession) {
          await loadUserWorkspace(currentSession);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not restore Supabase session.";
        toast.error("Authentication error", { description: msg });
      } finally {
        if (mounted) setIsHydrating(false);
      }
    };

    void initAuth();

    const { data: subscription } = authService.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);

      // Token refresh does not require re-fetching/re-initializing user_settings
      if (event === "TOKEN_REFRESHED") return;

      if (nextSession) {
        void loadUserWorkspace(nextSession).catch((err) => {
          const msg = err instanceof Error ? err.message : "Failed to load user workspace.";
          toast.error("Database load error", { description: msg });
        });
      } else {
        clearInMemoryWorkspace();
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadUserWorkspace, clearInMemoryWorkspace]);

  const refreshData = useCallback(async () => {
    if (!session) return;
    await loadUserWorkspace(session);
  }, [session, loadUserWorkspace]);

  // Combine persisted Supabase reminders + dynamic deadline reminders for display
  const reminders = useMemo(() => {
    const computed = syncReminders(purchases, dbReminders, preferences, getTodayISODate());
    // Merge persisted DB reminders (avoiding duplicates by purchaseId+dueDate)
    const byKey = new Map<string, ReminderRecord>();
    for (const r of dbReminders) {
      byKey.set(r.dedupeKey ?? r.id, r);
    }
    for (const r of computed.reminders) {
      const k = `${r.category}:${r.purchaseId}:${r.dueDate}`;
      if (!byKey.has(k) && !byKey.has(r.id)) {
        byKey.set(r.id, r);
      }
    }
    return Array.from(byKey.values());
  }, [purchases, dbReminders, preferences]);

  const notifications = useMemo(
    () => mergeRemindersIntoNotifications(dbNotifications, reminders),
    [dbNotifications, reminders]
  );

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
    try {
      localStorage.setItem(THEME_CACHE_KEY, preferences.theme);
    } catch {
      // ignore
    }
  }, [resolvedTheme, preferences.theme]);

  const setSelectedPurchaseId = (id: string | null) => {
    setSelectedPurchaseIdState(id);
    if (id === null) setDrawerMode("view");
  };

  const openPurchaseDrawer = (id: string, mode: "view" | "edit" = "view") => {
    setDrawerMode(mode);
    setSelectedPurchaseIdState(id);
  };

  const enableBrowserNotifications = useCallback(async (): Promise<BrowserPermissionState> => {
    const result = await requestBrowserNotificationPermission();
    setBrowserNotificationPermission(result);
    if (result === "granted") {
      const next: AppPreferences = {
        ...preferences,
        notifications: { ...preferences.notifications, browserNotifications: true },
      };
      setPreferences(next);
      if (userId) {
        void settingsService.saveSettings(userId, next).catch((e) => {
          toast.error("Failed to save setting", { description: e.message });
        });
      }
      toast.success("Browser notifications enabled", {
        description: "Alerts will appear while Recipio is open in your browser.",
      });
    } else if (result === "denied") {
      toast.error("Browser notifications blocked", {
        description: "Allow notifications for this site in your browser settings.",
      });
    } else if (result === "unsupported") {
      toast.info("Browser notifications unsupported");
    }
    return result;
  }, [preferences, userId]);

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
    const next = { ...preferences, theme };
    setPreferences(next);
    if (userId) {
      void settingsService.saveSettings(userId, next).catch((err) => {
        toast.error("Could not persist theme", { description: err.message });
      });
    }
  };

  const updateProfile = async (next: UserProfile) => {
    if (!userId) return;
    await settingsService.updateProfile(userId, next);
    setProfile(next);
    toast.success("Profile updated", { description: "Saved to Supabase." });
  };

  const updatePreferences = (updater: (prev: AppPreferences) => AppPreferences) => {
    setPreferences((prev) => {
      const next = updater(prev);
      if (userId) {
        void settingsService.saveSettings(userId, next).catch((err) => {
          toast.error("Failed to save preferences", { description: err.message });
        });
      }
      return next;
    });
  };

  const updateReminderSchedule = async (schedule: ReminderSchedule) => {
    const next = { ...preferences, reminderSchedule: schedule };
    setPreferences(next);
    if (userId) {
      await settingsService.saveSettings(userId, next);
    }
    toast.success("Reminder preferences saved", {
      description: "Custom expiry alert rules synced to Supabase.",
    });
  };

  const createCategory = async (name: string): Promise<CategoryRecord | null> => {
    if (!userId) return null;
    const created = await categoryService.createCategory(userId, name);
    setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
    toast.success(`Category "${created.name}" created`);
    return created;
  };

  const deleteCategory = async (categoryId: string) => {
    await categoryService.deleteCategory(categoryId);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    toast.success("Category deleted");
  };

  const addPurchase = async (
    input: Omit<Purchase, "id" | "createdAt">,
    sourceFile?: File
  ): Promise<Purchase> => {
    if (!userId) throw new Error("You must be signed in to save a receipt.");
    const created = await receiptService.createPurchase(userId, {
      purchase: input,
      categories,
      sourceFile,
    });
    setPurchases((prev) => [created, ...prev]);

    // Persist automatic reminders in `reminders` table for warranty expiry & return deadline
    const createdReminders: ReminderRecord[] = [];
    if (created.warrantyExpiryDate) {
      try {
        const wRem = await reminderService.createReminder(
          userId,
          {
            receiptId: created.id,
            warrantyId: created.warrantyId ?? null,
            title: `${created.productName} warranty expires on ${created.warrantyExpiryDate}`,
            description: `${created.warrantyProvider || created.vendor} warranty coverage ends on ${created.warrantyExpiryDate}.`,
            reminderType: "warranty",
            scheduledAt: created.warrantyExpiryDate,
          },
          [created, ...purchases]
        );
        createdReminders.push(wRem);
      } catch {
        // Non-fatal if reminder insert fails
      }
    }

    if (created.returnDeadline) {
      try {
        const rRem = await reminderService.createReminder(
          userId,
          {
            receiptId: created.id,
            returnPolicyId: created.returnPolicyId ?? null,
            title: `${created.productName} return window closes on ${created.returnDeadline}`,
            description: `${created.vendor} return eligibility expires on ${created.returnDeadline}.`,
            reminderType: "returns",
            scheduledAt: created.returnDeadline,
          },
          [created, ...purchases]
        );
        createdReminders.push(rRem);
      } catch {
        // Non-fatal if reminder insert fails
      }
    }

    if (createdReminders.length > 0) {
      setDbReminders((prev) => [...prev, ...createdReminders]);
    }

    // Persist an in-app notification in `notifications`
    try {
      const notif = await notificationService.createNotification(userId, {
        title: "New receipt saved to Receipt Vault",
        message: `${created.productName} (${formatCurrency(
          created.originalAmount ?? created.amount,
          created.currency ?? preferences.currency
        )}) from ${created.vendor} has been added.`,
        notificationType: "system",
      });
      setDbNotifications((prev) => [notif, ...prev]);
    } catch {
      // Non-fatal if notification insert fails
    }

    return created;
  };

  const updatePurchase = async (id: string, patch: Partial<Purchase>) => {
    if (!userId) return;
    const existing = purchases.find((p) => p.id === id);
    if (!existing) return;

    await receiptService.updatePurchase(userId, existing, patch, categories);
    // Refresh from Supabase so linked warrantyId/returnPolicyId/category stay exact
    const updatedList = await receiptService.listPurchases(userId, categories);
    setPurchases(updatedList);
    toast.success("Purchase updated", { description: "Changes synced to Supabase." });
  };

  const deletePurchase = async (id: string) => {
    if (!userId) return;
    const target = purchases.find((p) => p.id === id);
    if (!target) return;

    await receiptService.deletePurchases(userId, [target]);
    setPurchases((prev) => prev.filter((item) => item.id !== id));
    if (selectedPurchaseId === id) setSelectedPurchaseId(null);
    toast.success("Receipt removed", {
      description: `${target.productName} deleted from Receipt Vault.`,
    });
  };

  const deletePurchasesBulk = async (ids: string[]) => {
    if (!userId || ids.length === 0) return;
    const idSet = new Set(ids);
    const targets = purchases.filter((p) => idSet.has(p.id));
    await receiptService.deletePurchases(userId, targets);
    setPurchases((prev) => prev.filter((item) => !idSet.has(item.id)));
    if (selectedPurchaseId && idSet.has(selectedPurchaseId)) {
      setSelectedPurchaseId(null);
    }
    toast.success(`${ids.length} receipt${ids.length === 1 ? "" : "s"} removed`);
  };

  const getSignedReceiptUrl = useCallback(async (objectPath: string): Promise<string | null> => {
    if (!objectPath) return null;
    try {
      return await storageBucketService.createSignedReceiptUrl(objectPath, 3600);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load receipt file.";
      toast.error("File access error", { description: msg });
      return null;
    }
  }, []);

  const createReminder = async (input: CreateReminderInput) => {
    if (!userId) return;
    const created = await reminderService.createReminder(userId, input, purchases);
    setDbReminders((prev) => [...prev, created]);
    toast.success("Reminder created");
  };

  const updateReminder = async (
    reminderId: string,
    patch: { title?: string; description?: string; scheduledAt?: string }
  ) => {
    if (!userId) return;
    await reminderService.updateReminder(userId, reminderId, patch);
    const reloaded = await reminderService.listReminders(userId, purchases);
    setDbReminders(reloaded);
    toast.success("Reminder updated");
  };

  const completeReminder = async (reminderId: string) => {
    if (!userId) return;
    const isPersistedUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(reminderId);
    if (isPersistedUuid) {
      await reminderService.markReminderCompleted(userId, reminderId);
      setDbReminders((prev) =>
        prev.map((r) => (r.id === reminderId ? { ...r, status: "completed" } : r))
      );
    } else {
      // Materialize computed reminder in `reminders` table as completed
      const target = reminders.find((r) => r.id === reminderId);
      if (target) {
        const created = await reminderService.createReminder(
          userId,
          {
            receiptId: target.purchaseId,
            warrantyId: target.warrantyId,
            returnPolicyId: target.returnPolicyId,
            title: target.title,
            description: target.description,
            reminderType: target.category,
            scheduledAt: target.dueDate,
          },
          purchases
        );
        await reminderService.markReminderCompleted(userId, created.id);
        setDbReminders((prev) => [...prev, { ...created, status: "completed" }]);
      }
    }
    toast.success("Reminder marked completed");
  };

  const dismissReminder = async (reminderId: string) => {
    if (!userId) return;
    const isPersistedUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(reminderId);
    if (isPersistedUuid) {
      await reminderService.deleteReminder(userId, reminderId);
      setDbReminders((prev) => prev.filter((r) => r.id !== reminderId));
    }
    toast.success("Reminder dismissed");
  };

  const markNotificationRead = async (id: string) => {
    if (!userId) return;
    const isPersistedUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);
    if (isPersistedUuid) {
      await notificationService.markRead(userId, id);
      setDbNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    }
  };

  const markAllNotificationsRead = async () => {
    if (!userId) return;
    await notificationService.markAllRead(userId);
    setDbNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    toast.success("All notifications marked as read");
  };

  const deleteNotification = async (id: string) => {
    if (!userId) return;
    const target = notifications.find((n) => n.id === id);
    if (target?.isAutoReminder && target.reminderId) {
      await dismissReminder(target.reminderId);
      return;
    }
    const isPersistedUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);
    if (isPersistedUuid) {
      await notificationService.deleteNotification(userId, id);
      setDbNotifications((prev) => prev.filter((n) => n.id !== id));
    }
    toast.success("Notification dismissed");
  };

  const clearReadNotifications = async () => {
    if (!userId) return;
    await notificationService.clearRead(userId);
    setDbNotifications((prev) => prev.filter((n) => !n.read));
    toast.success("Cleared read notifications");
  };

  const signInWithPassword = async (email: string, password: string) => {
    const newSession = await authService.signIn(email, password);
    setSession(newSession);
    await loadUserWorkspace(newSession);
    toast.success("Welcome back to Recipio");
  };

  const signUpWithPassword = async (email: string, password: string, fullName: string) => {
    const res = await authService.signUp(email, password, fullName);
    if (res.session) {
      setSession(res.session);
      await loadUserWorkspace(res.session);
      toast.success("Account created — welcome to Recipio!");
    }
    return { needsEmailConfirmation: res.needsEmailConfirmation };
  };

  const signInWithGoogle = async () => {
    await authService.signInWithGoogle();
  };

  const signOut = async () => {
    await authService.signOut();
    setSession(null);
    clearInMemoryWorkspace();
    toast.info("Signed out of Recipio");
  };

  const updateUserPassword = async (newPassword: string) => {
    await authService.updatePassword(newPassword);
    toast.success("Password updated");
  };

  const exportPurchasesCsv = (subset?: Purchase[]) => {
    const list = subset ?? purchases;
    const headers = [
      "Product Name",
      "Vendor",
      "Invoice Number",
      "Purchase Date",
      "Amount",
      "Currency",
      "Payment Method",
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
      String(p.originalAmount ?? p.amount),
      p.currency ?? "INR",
      `"${(p.paymentMethod ?? "").replace(/"/g, '""')}"`,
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
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 3,
      profile,
      preferences,
      purchases,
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
      description: `${purchases.length} purchases exported as JSON.`,
    });
  };

  const downloadReceiptFile = async (purchase: Purchase) => {
    if (purchase.receiptImagePath) {
      try {
        const blob = await storageBucketService.downloadReceiptBlob(purchase.receiptImagePath);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = purchase.receiptFileName || "receipt";
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Receipt downloaded", { description: purchase.receiptFileName });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not download stored receipt.";
        toast.error("Storage download failed", { description: msg });
        return;
      }
    }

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
      purchase.rawOcrText ? `\n--- EXTRACTED OCR TEXT ---\n${purchase.rawOcrText}` : "",
      "----------------------------------------",
      "Synced with Recipio Supabase Cloud",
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
    toast.success("Receipt summary downloaded");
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
  const auth: AuthState = useMemo(
    () => ({ isAuthenticated: Boolean(session?.user), keepSignedIn: true }),
    [session]
  );

  const value: AppContextValue = {
    userId,
    purchases,
    categories,
    notifications,
    reminders,
    profile,
    preferences,
    auth,
    isHydrating,
    storageAdapterName: "Supabase PostgreSQL + Private Storage",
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
    createCategory,
    deleteCategory,
    addPurchase,
    updatePurchase,
    deletePurchase,
    deletePurchasesBulk,
    getSignedReceiptUrl,
    createReminder,
    updateReminder,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    completeReminder,
    dismissReminder,
    signInWithPassword,
    signUpWithPassword,
    signInWithGoogle,
    signOut,
    updateUserPassword,
    refreshData,
    exportPurchasesCsv,
    exportVaultBackup,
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
