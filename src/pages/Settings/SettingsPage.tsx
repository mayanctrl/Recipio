import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Switch from "@radix-ui/react-switch";
import { toast } from "sonner";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { Modal } from "@/components/common/Modal";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import type { CurrencyCode, DateFormatOption, ThemeMode } from "@/types/recipio";

const SETTINGS_SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "preferences", label: "Preferences" },
  { id: "notifications", label: "Notification Settings" },
  { id: "data", label: "Data Management" },
  { id: "security", label: "Security" },
] as const;

export function SettingsPage() {
  const {
    profile,
    updateProfile,
    preferences,
    updatePreferences,
    setTheme,
    categories,
    createCategory,
    deleteCategory,
    storageAdapterName,
    browserNotificationPermission,
    enableBrowserNotifications,
    exportPurchasesCsv,
    exportVaultBackup,
    downloadAllReceipts,
    updateUserPassword,
    signOut,
  } = useApp();
  const navigate = useNavigate();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [activeNav, setActiveNav] = useState<(typeof SETTINGS_SECTIONS)[number]["id"]>("profile");
  const [fullName, setFullName] = useState(profile.fullName);
  const [email, setEmail] = useState(profile.email);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);

  const [newCategoryName, setNewCategoryName] = useState("");
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState("");
  const [pwdNew, setPwdNew] = useState("");
  const [pwdConfirm, setPwdConfirm] = useState("");

  useEffect(() => {
    setFullName(profile.fullName);
    setEmail(profile.email);
    setAvatarUrl(profile.avatarUrl);
  }, [profile]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.id.replace("settings-", "") as (typeof SETTINGS_SECTIONS)[number]["id"];
            if (SETTINGS_SECTIONS.some((s) => s.id === id)) {
              setActiveNav(id);
            }
            break;
          }
        }
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: 0.1 }
    );

    SETTINGS_SECTIONS.forEach((s) => {
      const el = document.getElementById(`settings-${s.id}`);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  const initials = (fullName || "U")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const scrollToSection = (id: (typeof SETTINGS_SECTIONS)[number]["id"]) => {
    setActiveNav(id);
    const el = document.getElementById(`settings-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleAvatarUpload = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAvatarUrl(reader.result);
        void updateProfile({ fullName, email, avatarUrl: reader.result }).catch((err) => {
          toast.error("Avatar upload failed", { description: err.message });
        });
      }
    };
    reader.readAsDataURL(files[0]);
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) {
      toast.error("Name and email are required");
      return;
    }
    try {
      await updateProfile({ fullName: fullName.trim(), email: email.trim(), avatarUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save profile.";
      toast.error("Profile update failed", { description: msg });
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdNew.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    if (pwdNew !== pwdConfirm) {
      toast.error("New passwords do not match");
      return;
    }
    try {
      await updateUserPassword(pwdNew);
      setPwdCurrent("");
      setPwdNew("");
      setPwdConfirm("");
      setPasswordModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update password.";
      toast.error("Password update failed", { description: msg });
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      await createCategory(newCategoryName.trim());
      setNewCategoryName("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create category.";
      toast.error("Category creation failed", { description: msg });
    }
  };

  const themeChoices: Array<{ id: ThemeMode; title: string; subtitle: string }> = [
    { id: "light", title: "Light Mode", subtitle: "Pure white workspace" },
    { id: "dark", title: "Dark Mode", subtitle: "Obsidian black surface" },
    { id: "system", title: "System Default", subtitle: "Match OS appearance" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section>
        <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
          Manage your profile, appearance, notification rules, and account security.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Navigation */}
        <nav aria-label="Settings sections" className="lg:col-span-3">
          <Card className="flex flex-row gap-1 overflow-x-auto p-2 lg:sticky lg:top-24 lg:flex-col">
            {SETTINGS_SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollToSection(sec.id)}
                className={cn(
                  "btn-press shrink-0 rounded-[8px] px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors",
                  activeNav === sec.id
                    ? "bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                {sec.label}
              </button>
            ))}
          </Card>
        </nav>

        {/* Right Sections */}
        <div className="space-y-6 lg:col-span-9">
          {/* Profile */}
          <Card id="settings-profile" className="scroll-mt-24 p-6">
            <form onSubmit={handleProfileSave} className="space-y-5">
              <div className="flex items-center justify-between border-b border-[var(--border-divider)] pb-4">
                <h2 className="text-[18px] font-medium text-[var(--text-primary)]">Profile</h2>
                <Button type="submit" variant="primary" size="sm">
                  Save Changes
                </Button>
              </div>

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={fullName}
                    className="size-16 rounded-full object-cover border border-[var(--border-default)]"
                  />
                ) : (
                  <div className="flex size-16 items-center justify-center rounded-full bg-[#1a472a] text-[18px] font-semibold text-[#d1fae5]">
                    {initials}
                  </div>
                )}

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAvatarUpload(e.target.files)}
                />

                <div className="flex items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    Change Photo
                  </Button>
                  {avatarUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setAvatarUrl(undefined);
                        updateProfile({ fullName, email, avatarUrl: undefined });
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-name"
                    className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
                  >
                    Full Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="profile-email"
                    className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
                  >
                    Email Address
                  </label>
                  <input
                    id="profile-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </form>
          </Card>

          {/* Preferences */}
          <Card id="settings-preferences" className="scroll-mt-24 space-y-5 p-6">
            <h2 className="text-[18px] font-medium text-[var(--text-primary)]">Preferences</h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {themeChoices.map((choice) => {
                const selected = preferences.theme === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => {
                      setTheme(choice.id);
                      toast.success(`Theme set to ${choice.title}`);
                    }}
                    className={cn(
                      "btn-press flex flex-col items-start gap-1 rounded-[8px] p-3.5 text-left transition-colors",
                      selected
                        ? "border-2 border-[#00b571] bg-[var(--bg-subtle)]"
                        : "border border-[var(--border-input)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]"
                    )}
                  >
                    <span className="text-[14px] font-medium text-[var(--text-primary)]">
                      {choice.title}
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      {choice.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="date-format"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
                >
                  Date Format
                </label>
                <select
                  id="date-format"
                  value={preferences.dateFormat}
                  onChange={(e) =>
                    updatePreferences((prev) => ({
                      ...prev,
                      dateFormat: e.target.value as DateFormatOption,
                    }))
                  }
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--text-primary)]"
                >
                  <option value="DD MMM YYYY">DD MMM YYYY (07 Dec 2026)</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY (07/12/2026)</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-07)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="currency-pref"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
                >
                  Currency Preference
                </label>
                <select
                  id="currency-pref"
                  value={preferences.currency}
                  onChange={(e) =>
                    updatePreferences((prev) => ({
                      ...prev,
                      currency: e.target.value as CurrencyCode,
                    }))
                  }
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--text-primary)]"
                >
                  <option value="INR">INR (₹) — Indian Rupee</option>
                  <option value="USD">USD ($) — US Dollar</option>
                  <option value="EUR">EUR (€) — Euro</option>
                  <option value="GBP">GBP (£) — British Pound</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Notification Settings */}
          <Card id="settings-notifications" className="scroll-mt-24 space-y-4 p-6">
            <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
              Notification Settings
            </h2>

            <div className="divide-y divide-[var(--border-divider)]">
              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-[14px] font-medium text-[var(--text-primary)]">
                    Browser Notifications
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Desktop alerts via Web Notifications API (permission: {browserNotificationPermission})
                  </p>
                </div>
                <Switch.Root
                  aria-label="Browser Notifications"
                  checked={
                    Boolean(preferences.notifications.browserNotifications) &&
                    browserNotificationPermission === "granted"
                  }
                  onCheckedChange={(checked) => {
                    if (checked && browserNotificationPermission !== "granted") {
                      void enableBrowserNotifications();
                      return;
                    }
                    updatePreferences((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, browserNotifications: checked },
                    }));
                  }}
                  className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--border-input)] transition-colors data-[state=checked]:bg-[#1a472a]"
                >
                  <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
                </Switch.Root>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-[14px] font-medium text-[var(--text-primary)]">
                    Email Notifications
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Preference saved for {email} — actual delivery requires future Supabase Edge Functions
                  </p>
                </div>
                <Switch.Root
                  aria-label="Email Notifications"
                  checked={preferences.notifications.emailNotifications}
                  onCheckedChange={(checked) =>
                    updatePreferences((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, emailNotifications: checked },
                    }))
                  }
                  className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--border-input)] transition-colors data-[state=checked]:bg-[#1a472a]"
                >
                  <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
                </Switch.Root>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-[14px] font-medium text-[var(--text-primary)]">
                    Warranty Expiry Reminders
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Alert 30, 7, and 1 day before coverage ends
                  </p>
                </div>
                <Switch.Root
                  aria-label="Warranty Expiry Reminders"
                  checked={preferences.notifications.warrantyReminders}
                  onCheckedChange={(checked) =>
                    updatePreferences((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, warrantyReminders: checked },
                    }))
                  }
                  className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--border-input)] transition-colors data-[state=checked]:bg-[#1a472a]"
                >
                  <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
                </Switch.Root>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-[14px] font-medium text-[var(--text-primary)]">
                    Return Window Alerts
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Alert 48 hours before return eligibility closes
                  </p>
                </div>
                <Switch.Root
                  aria-label="Return Window Alerts"
                  checked={preferences.notifications.returnAlerts}
                  onCheckedChange={(checked) =>
                    updatePreferences((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, returnAlerts: checked },
                    }))
                  }
                  className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--border-input)] transition-colors data-[state=checked]:bg-[#1a472a]"
                >
                  <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
                </Switch.Root>
              </div>
            </div>
          </Card>

          {/* Data Management & Security */}
          <Card id="settings-data" className="scroll-mt-24 space-y-5 p-6">
            <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
              Data Management &amp; Security
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              Active storage adapter: <span className="font-medium text-[var(--text-primary)]">{storageAdapterName}</span>
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" size="sm" onClick={() => exportPurchasesCsv()}>
                Export Purchase Data (CSV)
              </Button>
              <Button variant="secondary" size="sm" onClick={downloadAllReceipts}>
                Download All Receipts
              </Button>
              <Button variant="secondary" size="sm" onClick={exportVaultBackup}>
                Export JSON Backup
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setPasswordModalOpen(true)}>
                Change Password
              </Button>
            </div>

            {/* Custom Categories */}
            <div className="space-y-3 border-t border-[var(--border-divider)] pt-4">
              <p className="text-[14px] font-medium text-[var(--text-primary)]">
                Categories ({categories.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <span
                    key={cat.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--text-primary)]"
                  >
                    {cat.name}
                    {!cat.isDefault && (
                      <button
                        type="button"
                        aria-label={`Delete category ${cat.name}`}
                        onClick={() => void deleteCategory(cat.id)}
                        className="ml-0.5 text-[var(--text-muted)] hover:text-red-600"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <form onSubmit={(e) => void handleAddCategory(e)} className="flex max-w-sm gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Add custom category..."
                  className="h-9 flex-1 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-primary)]"
                />
                <Button type="submit" variant="secondary" size="sm">
                  Add
                </Button>
              </form>
            </div>

            <div
              id="settings-security"
              className="scroll-mt-24 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-divider)] pt-4"
            >
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void signOut().then(() => navigate("/signin"));
                }}
              >
                Sign Out
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={passwordModalOpen}
        onOpenChange={setPasswordModalOpen}
        title="Change Password"
        description="Update your Supabase Auth password."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Current Password (optional)
            </label>
            <input
              type="password"
              value={pwdCurrent}
              onChange={(e) => setPwdCurrent(e.target.value)}
              className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={pwdNew}
              onChange={(e) => setPwdNew(e.target.value)}
              className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={pwdConfirm}
              onChange={(e) => setPwdConfirm(e.target.value)}
              className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setPasswordModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
