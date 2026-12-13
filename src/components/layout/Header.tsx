import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Bell,
  CheckCheck,
  ChevronDown,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import { formatCurrency, getWarrantyStatus } from "@/utils/format";

interface HeaderProps {
  onOpenMobileMenu: () => void;
}

const SEARCH_PLACEHOLDERS: Record<string, string> = {
  "/dashboard": "Search receipts, vendors, or warranties...",
  "/vault": "Search receipts, vendors, or invoice #...",
  "/scanner": "Jump to receipt or vendor (⌘K)...",
  "/warranty": "Search protected products...",
  "/notifications": "Search alerts and reminders...",
  "/analytics": "Quick search receipts (⌘K)...",
  "/settings": "Quick search receipts (⌘K)...",
};

export function Header({ onOpenMobileMenu }: HeaderProps) {
  const {
    purchases,
    preferences,
    globalSearch,
    setGlobalSearch,
    resolvedTheme,
    setTheme,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    setSelectedPurchaseId,
    profile,
    signOut,
  } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);

  const placeholder =
    SEARCH_PLACEHOLDERS[location.pathname] ?? "Search receipts, vendors, or warranties...";

  const pageFiltersInline =
    location.pathname === "/vault" ||
    location.pathname === "/warranty" ||
    location.pathname === "/notifications" ||
    location.pathname === "/dashboard";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const quickResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    return purchases
      .filter(
        (p) =>
          p.productName.toLowerCase().includes(q) ||
          p.vendor.toLowerCase().includes(q) ||
          p.invoiceNumber.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [purchases, globalSearch]);

  const showQuickDropdown =
    searchFocused && !pageFiltersInline && globalSearch.trim().length > 0;

  const recentNotifications = useMemo(() => notifications.slice(0, 4), [notifications]);

  const initials = profile.fullName
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-[66px] items-center justify-between gap-4 border-b border-[var(--border-header)] bg-[var(--bg-surface)] px-4 sm:px-6">
      <div className="flex flex-1 items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="btn-press inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] lg:hidden"
        >
          <Menu size={18} />
        </button>

        <div ref={searchBoxRef} className="relative flex-1 max-w-md">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
          />
          <input
            ref={searchInputRef}
            type="search"
            aria-label={placeholder}
            value={globalSearch}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setGlobalSearch(e.target.value);
              setSearchFocused(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && globalSearch.trim() && !pageFiltersInline) {
                setSearchFocused(false);
                navigate("/vault");
              } else if (e.key === "Escape") {
                setSearchFocused(false);
              }
            }}
            placeholder={placeholder}
            className="h-9 w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] pl-9 pr-14 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:border-[#00b571] focus:outline-none"
          />
          {globalSearch ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setGlobalSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X size={14} />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] sm:inline-block">
              ⌘K
            </kbd>
          )}

          {showQuickDropdown && (
            <div className="animate-modal-in absolute left-0 right-0 top-11 z-50 rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
              {quickResults.length === 0 ? (
                <p className="px-3 py-4 text-center text-[13px] text-[var(--text-secondary)]">
                  No matching receipts for &ldquo;{globalSearch.trim()}&rdquo;
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-divider)]">
                  {quickResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedPurchaseId(item.id);
                        setSearchFocused(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.productName}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">
                          {item.vendor} • {item.invoiceNumber}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
                          {formatCurrency(item.amount, preferences.currency)}
                        </span>
                        <StatusBadge status={getWarrantyStatus(item)} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-1 border-t border-[var(--border-divider)] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSearchFocused(false);
                    navigate("/vault");
                  }}
                  className="flex w-full items-center justify-center rounded-[8px] py-1.5 text-[12px] font-medium text-[#046307] hover:bg-[var(--bg-subtle)] dark:text-[#34d399]"
                >
                  Open in Receipt Vault →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className="btn-press inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          {resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        {/* Notifications Dropdown */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label={`Notifications (${unreadCount} unread)`}
              className="btn-press relative inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 size-2 rounded-full bg-[#00b571] ring-2 ring-[var(--bg-surface)]"
                />
              )}
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className="animate-modal-in z-50 w-80 sm:w-96 rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 shadow-lg"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-divider)] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-medium text-[var(--text-primary)]">
                    Reminders &amp; Alerts
                  </span>
                  {unreadCount > 0 && (
                    <span className="rounded-full bg-[#d1fae5] px-2 py-0.5 text-[11px] font-medium text-[#1a472a]">
                      {unreadCount} new
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
                  >
                    <CheckCheck size={14} />
                    Mark all read
                  </button>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto py-1">
                {recentNotifications.length === 0 ? (
                  <p className="px-3 py-6 text-center text-[13px] text-[var(--text-secondary)]">
                    No notifications right now.
                  </p>
                ) : (
                  recentNotifications.map((item) => (
                    <DropdownMenu.Item
                      key={item.id}
                      onSelect={() => {
                        markNotificationRead(item.id);
                        if (item.relatedPurchaseId) {
                          setSelectedPurchaseId(item.relatedPurchaseId);
                        } else {
                          navigate("/notifications");
                        }
                      }}
                      className={cn(
                        "flex cursor-pointer flex-col gap-1 rounded-[8px] px-3 py-2.5 outline-none transition-colors hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-subtle)]",
                        !item.read && "bg-[var(--bg-mint-soft)]"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                          {!item.read && (
                            <span className="size-2 shrink-0 rounded-full bg-[#00b571]" />
                          )}
                          <span className="line-clamp-1">{item.title}</span>
                        </span>
                      </div>
                      <p className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">
                        {item.description}
                      </p>
                      <span className="text-[11px] text-[var(--text-muted)]">{item.timestamp}</span>
                    </DropdownMenu.Item>
                  ))
                )}
              </div>

              <div className="border-t border-[var(--border-divider)] pt-1.5">
                <DropdownMenu.Item
                  onSelect={() => navigate("/notifications")}
                  className="flex cursor-pointer items-center justify-center rounded-[8px] py-2 text-[12px] font-medium text-[#046307] outline-none hover:bg-[var(--bg-subtle)] dark:text-[#34d399]"
                >
                  View all notifications →
                </DropdownMenu.Item>
              </div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        {/* Profile Dropdown */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              className="btn-press inline-flex h-[38px] items-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] pl-1.5 pr-2.5 hover:bg-[var(--bg-subtle)]"
            >
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.fullName}
                  className="size-7 rounded-full object-cover"
                />
              ) : (
                <span className="flex size-7 items-center justify-center rounded-full bg-[#1a472a] text-[11px] font-semibold text-[#d1fae5]">
                  {initials}
                </span>
              )}
              <ChevronDown size={15} className="text-[var(--text-secondary)]" />
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className="animate-modal-in z-50 w-56 rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
            >
              <div className="border-b border-[var(--border-divider)] px-3 py-2">
                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {profile.fullName}
                </p>
                <p className="truncate text-[12px] text-[var(--text-secondary)]">{profile.email}</p>
              </div>

              <div className="py-1">
                <DropdownMenu.Item
                  onSelect={() => navigate("/settings")}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-subtle)]"
                >
                  <Settings size={15} className="text-[var(--text-secondary)]" />
                  Profile &amp; Settings
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => navigate("/")}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-subtle)]"
                >
                  <ExternalLink size={15} className="text-[var(--text-secondary)]" />
                  Public Landing Page
                </DropdownMenu.Item>
              </div>

              <div className="border-t border-[var(--border-divider)] pt-1">
                <DropdownMenu.Item
                  onSelect={() => {
                    signOut();
                    navigate("/signin");
                  }}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] text-red-600 outline-none hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <LogOut size={15} />
                  Sign Out
                </DropdownMenu.Item>
              </div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  );
}
