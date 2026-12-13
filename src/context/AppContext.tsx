import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { storageService } from "@/services/storageService";
import type {
  AppPreferences,
  AuthState,
  NotificationItem,
  Purchase,
  ReminderSchedule,
  ThemeMode,
  UserProfile,
} from "@/types/recipio";
import { formatCurrency, formatDate, getReturnStatus, getWarrantyStatus } from "@/utils/format";

interface AppContextValue {
  purchases: Purchase[];
  notifications: NotificationItem[];
  profile: UserProfile;
  preferences: AppPreferences;
  auth: AuthState;
  globalSearch: string;
  setGlobalSearch: (value: string) => void;
  resolvedTheme: "light" | "dark";
  setTheme: (theme: ThemeMode) => void;
  updateProfile: (profile: UserProfile) => void;
  updatePreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
  updateReminderSchedule: (schedule: ReminderSchedule) => void;
  addPurchase: (purchase: Omit<Purchase, "id" | "createdAt">) => Purchase;
  updatePurchase: (id: string, patch: Partial<Purchase>) => void;
  deletePurchase: (id: string) => void;
  deletePurchasesBulk: (ids: string[]) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => void;
  clearReadNotifications: () => void;
  signIn: (email: string, keepSignedIn?: boolean) => void;
  signOut: () => void;
  deleteAccountReset: () => void;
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

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [purchases, setPurchases] = useState<Purchase[]>(() => storageService.getPurchases());
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    storageService.getNotifications()
  );
  const [profile, setProfile] = useState<UserProfile>(() => storageService.getProfile());
  const [preferences, setPreferences] = useState<AppPreferences>(() => storageService.getPreferences());
  const [auth, setAuth] = useState<AuthState>(() => storageService.getAuth());
  const [globalSearch, setGlobalSearch] = useState("");
  const [selectedPurchaseId, setSelectedPurchaseIdState] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<"view" | "edit">("view");
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false
  );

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

  useEffect(() => storageService.savePurchases(purchases), [purchases]);
  useEffect(() => storageService.saveNotifications(notifications), [notifications]);
  useEffect(() => storageService.saveProfile(profile), [profile]);
  useEffect(() => storageService.savePreferences(preferences), [preferences]);
  useEffect(() => storageService.saveAuth(auth), [auth]);

  const setTheme = (theme: ThemeMode) => {
    setPreferences((prev) => ({ ...prev, theme }));
  };

  const updateProfile = (next: UserProfile) => {
    setProfile(next);
    toast.success("Profile updated", { description: "Your account details have been saved." });
  };

  const updatePreferences = (updater: (prev: AppPreferences) => AppPreferences) => {
    setPreferences((prev) => updater(prev));
  };

  const updateReminderSchedule = (schedule: ReminderSchedule) => {
    setPreferences((prev) => ({ ...prev, reminderSchedule: schedule }));
    toast.success("Reminder preferences saved", {
      description: "Custom expiry alert rules updated.",
    });
  };

  const addPurchase = (input: Omit<Purchase, "id" | "createdAt">): Purchase => {
    const created: Purchase = {
      ...input,
      id: `pur-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setPurchases((prev) => [created, ...prev]);

    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      title: "New receipt saved to Receipt Vault",
      description: `${created.productName} (${formatCurrency(
        created.amount,
        preferences.currency
      )}) from ${created.vendor} has been added.`,
      timestamp: "Just now",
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
    setPurchases((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    toast.success("Purchase updated", { description: "Changes synced to your vault." });
  };

  const deletePurchase = (id: string) => {
    const target = purchases.find((p) => p.id === id);
    setPurchases((prev) => prev.filter((item) => item.id !== id));
    if (selectedPurchaseId === id) setSelectedPurchaseId(null);
    toast.success("Receipt removed", {
      description: target ? `${target.productName} deleted from Receipt Vault.` : undefined,
    });
  };

  const deletePurchasesBulk = (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setPurchases((prev) => prev.filter((item) => !idSet.has(item.id)));
    if (selectedPurchaseId && idSet.has(selectedPurchaseId)) {
      setSelectedPurchaseId(null);
    }
    toast.success(`${ids.length} receipt${ids.length === 1 ? "" : "s"} removed`, {
      description: "Selected records were deleted from Receipt Vault.",
    });
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    toast.success("All caught up", { description: "All notifications marked as read." });
  };

  const deleteNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    toast.success("Notification dismissed");
  };

  const clearReadNotifications = () => {
    const readCount = notifications.filter((n) => n.read).length;
    if (readCount === 0) return;
    setNotifications((prev) => prev.filter((n) => !n.read));
    toast.success(`Cleared ${readCount} read notification${readCount === 1 ? "" : "s"}`);
  };

  const signIn = (email: string, keepSignedIn = true) => {
    setProfile((prev) => ({
      ...prev,
      email: email || prev.email,
    }));
    setAuth({ isAuthenticated: true, keepSignedIn });
    toast.success("Welcome back to Recipio");
  };

  const signOut = () => {
    setAuth({ isAuthenticated: false, keepSignedIn: false });
    toast.info("Signed out of Recipio");
  };

  const deleteAccountReset = () => {
    storageService.resetDemo();
    setPurchases(storageService.getPurchases());
    setNotifications(storageService.getNotifications());
    setProfile(storageService.getProfile());
    setPreferences(storageService.getPreferences());
    setAuth({ isAuthenticated: false, keepSignedIn: false });
    toast.success("Demo account data reset");
  };

  const restoreDemoData = () => {
    storageService.resetDemo();
    setPurchases(storageService.getPurchases());
    setNotifications(storageService.getNotifications());
    setProfile(storageService.getProfile());
    setPreferences(storageService.getPreferences());
    setAuth({ isAuthenticated: true, keepSignedIn: true });
    toast.success("Demo data restored", {
      description: "Default sample purchases and notifications are back.",
    });
  };

  const exportPurchasesCsv = (subset?: Purchase[]) => {
    const list = subset ?? purchases;
    const headers = [
      "Product Name",
      "Vendor",
      "Invoice Number",
      "Purchase Date",
      "Amount (Base INR)",
      "Category",
      "Warranty Provider",
      "Warranty Duration (Months)",
      "Warranty Expiry Date",
      "Warranty Status",
      "Return Deadline",
      "Return Status",
    ];
    const rows = list.map((p) => [
      `"${p.productName.replace(/"/g, '""')}"`,
      `"${p.vendor.replace(/"/g, '""')}"`,
      p.invoiceNumber,
      p.purchaseDate,
      String(p.amount),
      p.category,
      `"${(p.warrantyProvider ?? "").replace(/"/g, '""')}"`,
      String(p.warrantyDurationMonths),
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
    a.download = `recipio-purchases-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exported", { description: `${list.length} purchase records exported.` });
  };

  const exportVaultBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      profile,
      preferences,
      purchases,
      notifications,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recipio-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Vault backup exported", {
      description: `${purchases.length} purchases saved as JSON.`,
    });
  };

  const importVaultBackup = (jsonText: string): boolean => {
    try {
      const parsed = JSON.parse(jsonText) as {
        purchases?: Purchase[];
        notifications?: NotificationItem[];
        profile?: UserProfile;
        preferences?: AppPreferences;
      };
      if (!parsed || !Array.isArray(parsed.purchases)) {
        toast.error("Invalid backup file", {
          description: "The selected JSON file does not contain valid Recipio purchases.",
        });
        return false;
      }
      setPurchases(parsed.purchases);
      if (Array.isArray(parsed.notifications)) setNotifications(parsed.notifications);
      if (parsed.profile?.fullName && parsed.profile?.email) setProfile(parsed.profile);
      if (parsed.preferences?.theme) setPreferences(parsed.preferences);
      toast.success("Vault backup imported", {
        description: `Loaded ${parsed.purchases.length} purchase records.`,
      });
      return true;
    } catch {
      toast.error("Could not parse backup file");
      return false;
    }
  };

  const downloadReceiptFile = (purchase: Purchase) => {
    const content = [
      "RECIPIO — VERIFIED PURCHASE LEDGER",
      "Every Purchase. Always Protected.",
      "----------------------------------------",
      `Product:          ${purchase.productName}`,
      `Vendor:           ${purchase.vendor}`,
      `Invoice Number:   ${purchase.invoiceNumber}`,
      `Purchase Date:    ${formatDate(purchase.purchaseDate, preferences.dateFormat)}`,
      `Amount Paid:      ${formatCurrency(purchase.amount, preferences.currency)}`,
      `Category:         ${purchase.category}`,
      `Warranty:         ${
        purchase.warrantyDurationMonths > 0
          ? `${purchase.warrantyDurationMonths} Months (Expires ${formatDate(
              purchase.warrantyExpiryDate,
              preferences.dateFormat
            )})`
          : "No warranty attached"
      }`,
      `Return Deadline:  ${
        purchase.returnDeadline
          ? formatDate(purchase.returnDeadline, preferences.dateFormat)
          : "N/A"
      }`,
      `Original File:    ${purchase.receiptFileName} (${purchase.receiptFileSize})`,
      "----------------------------------------",
      "Generated locally by Recipio Frontend Vault",
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${purchase.invoiceNumber || purchase.id}-receipt.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Receipt downloaded", { description: purchase.receiptFileName });
  };

  const downloadAllReceipts = () => {
    const archiveSummary = purchases
      .map(
        (p, idx) =>
          `${idx + 1}. ${p.productName} | ${p.vendor} | ${p.invoiceNumber} | ${formatCurrency(
            p.amount,
            preferences.currency
          )} | File: ${p.receiptFileName}`
      )
      .join("\n");
    const blob = new Blob([`RECIPIO VAULT ARCHIVE (${purchases.length} RECEIPTS)\n\n${archiveSummary}`], {
      type: "text/plain;charset=utf-8;",
    });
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
    profile,
    preferences,
    auth,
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
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
    signIn,
    signOut,
    deleteAccountReset,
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
