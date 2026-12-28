import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Checkbox from "@radix-ui/react-checkbox";
import {
  AlertCircle,
  Bell,
  BellRing,
  CalendarClock,
  CalendarX,
  Check,
  CheckCheck,
  CheckCircle2,
  MailOpen,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { EmptyState } from "@/components/common/EmptyState";
import { Modal } from "@/components/common/Modal";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import {
  browserNotificationProvider,
  emailNotificationProviderStub,
} from "@/reminders/notificationProviders";
import type { NotificationCategory, NotificationItem } from "@/types/recipio";

const TABS: Array<{ id: "all" | NotificationCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "warranty", label: "Warranty" },
  { id: "returns", label: "Returns" },
  { id: "system", label: "System" },
];

export function NotificationsPage() {
  const {
    notifications,
    reminders,
    purchases,
    unreadCount,
    globalSearch,
    preferences,
    browserNotificationPermission,
    enableBrowserNotifications,
    sendTestBrowserNotification,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    completeReminder,
    dismissReminder,
    createReminder,
    clearReadNotifications,
    updateReminderSchedule,
    setSelectedPurchaseId,
  } = useApp();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<"all" | NotificationCategory>("all");
  const [schedule, setSchedule] = useState(preferences.reminderSchedule);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newReceiptId, setNewReceiptId] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newType, setNewType] = useState<"warranty" | "returns" | "custom">("warranty");
  const [newDesc, setNewDesc] = useState("");

  useEffect(() => {
    setSchedule(preferences.reminderSchedule);
  }, [preferences.reminderSchedule]);

  const overdueRemindersCount = useMemo(
    () => reminders.filter((r) => r.status === "overdue").length,
    [reminders]
  );

  const upcomingRemindersCount = useMemo(
    () => reminders.filter((r) => r.status === "upcoming").length,
    [reminders]
  );

  const tabCounts = useMemo(() => {
    return {
      all: notifications.length,
      warranty: notifications.filter((n) => n.category === "warranty").length,
      returns: notifications.filter((n) => n.category === "returns").length,
      system: notifications.filter((n) => n.category === "system").length,
    };
  }, [notifications]);

  const readCount = notifications.length - unreadCount;

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return notifications.filter((item) => {
      if (activeTab !== "all" && item.category !== activeTab) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.relatedProductName ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [notifications, activeTab, globalSearch]);

  const renderIcon = (item: NotificationItem) => {
    if (item.actionType === "retry") {
      return (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)]">
          <AlertCircle size={19} />
        </span>
      );
    }
    if (item.urgent && item.category === "warranty") {
      return (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[#0b1215] text-[#00b571] dark:bg-[#00b571] dark:text-[#0b1215]">
          <ShieldCheck size={19} />
        </span>
      );
    }
    if (item.category === "returns") {
      return (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
          <RotateCcw size={19} />
        </span>
      );
    }
    if (item.category === "warranty") {
      return (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
          <ShieldCheck size={19} />
        </span>
      );
    }
    return (
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
        <ScanLine size={19} />
      </span>
    );
  };

  const scheduleRows: Array<{ key: "days30" | "days7" | "days3" | "days1"; label: string }> = [
    { key: "days30", label: "30 days before expiry" },
    { key: "days7", label: "7 days before expiry" },
    { key: "days3", label: "3 days before expiry" },
    { key: "days1", label: "1 day before expiry" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
            Reminders &amp; Notifications
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Never miss an important purchase deadline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={purchases.length === 0}
            onClick={() => {
              setNewReceiptId(purchases[0]?.id ?? "");
              setCreateOpen(true);
            }}
          >
            New Reminder
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={readCount === 0}
            onClick={() => void clearReadNotifications()}
          >
            <Trash2 size={15} />
            Clear Read
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={unreadCount === 0}
            onClick={markAllNotificationsRead}
          >
            <CheckCheck size={16} />
            Mark All as Read
          </Button>
        </div>
      </section>

      {/* 3 Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Unread Notifications
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {unreadCount}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <MailOpen size={20} />
          </span>
        </Card>

        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Upcoming Reminders
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {upcomingRemindersCount}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <CalendarClock size={20} />
          </span>
        </Card>

        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Overdue Reminders
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {overdueRemindersCount}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)]">
            <CalendarX size={20} />
          </span>
        </Card>
      </section>

      {/* Main Content + Reminder Schedule */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Notifications Feed */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-3">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "btn-press rounded-[8px] px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                  activeTab === tab.id
                    ? "bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                {tab.label} ({tabCounts[tab.id]})
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Bell size={22} />}
              title="No notifications in this view"
              description="You're all caught up on reminders and system alerts."
            />
          ) : (
            <Card className="divide-y divide-[var(--border-divider)] overflow-hidden">
              {filtered.map((item) => (
                <article
                  key={item.id}
                  className={cn(
                    "flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between transition-colors",
                    !item.read && "bg-[var(--bg-mint-soft)]"
                  )}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {renderIcon(item)}
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {!item.read && (
                          <span
                            aria-label="Unread"
                            className="size-2 shrink-0 rounded-full bg-[#00b571]"
                          />
                        )}
                        <h2 className="text-[15px] font-medium text-[var(--text-primary)]">
                          {item.title}
                        </h2>
                        {item.reminderStatus === "overdue" && (
                          <span className="rounded-full bg-[#0b1215] px-2 py-0.5 text-[10px] font-medium text-white dark:bg-[#00b571] dark:text-[#0b1215]">
                            Overdue
                          </span>
                        )}
                        {item.reminderStatus === "completed" && (
                          <span className="rounded-full bg-[#d1fae5] px-2 py-0.5 text-[10px] font-medium text-[#1a472a]">
                            Completed
                          </span>
                        )}
                      </div>
                      <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                        {item.description}
                      </p>
                      <p className="text-[12px] font-medium text-[var(--text-muted)]">
                        {item.timestamp}
                        {item.relatedProductName ? ` • ${item.relatedProductName}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 self-end sm:self-start">
                    {item.isAutoReminder &&
                      item.reminderId &&
                      item.reminderStatus !== "completed" && (
                        <button
                          type="button"
                          onClick={() => completeReminder(item.reminderId!)}
                          title="Mark reminder completed"
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border-default)] px-2.5 py-1.5 text-[12px] font-medium text-[#046307] hover:bg-[#d1fae5]/50 dark:text-[#34d399]"
                        >
                          <CheckCircle2 size={13} />
                          Complete
                        </button>
                      )}

                    {!item.read && (
                      <button
                        type="button"
                        onClick={() => markNotificationRead(item.id)}
                        className="rounded-[8px] border border-[var(--border-default)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      >
                        Mark read
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(item.id);
                        if (item.actionType === "retry") {
                          navigate("/scanner?mode=manual");
                        } else if (item.relatedPurchaseId) {
                          const exists = purchases.some((p) => p.id === item.relatedPurchaseId);
                          if (exists) {
                            setSelectedPurchaseId(item.relatedPurchaseId);
                          } else {
                            toast.info("Receipt no longer in vault", {
                              description: "This purchase was previously removed from Receipt Vault.",
                            });
                          }
                        }
                      }}
                      className="rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium text-[#046307] hover:bg-[#d1fae5]/60 dark:text-[#34d399]"
                    >
                      {item.actionType === "retry" ? "Retry" : "View Details"}
                    </button>

                    <button
                      type="button"
                      aria-label={`Dismiss notification: ${item.title}`}
                      onClick={() =>
                        item.isAutoReminder && item.reminderId
                          ? dismissReminder(item.reminderId)
                          : deleteNotification(item.id)
                      }
                      className="inline-flex size-8 items-center justify-center rounded-[8px] text-[var(--text-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              ))}
            </Card>
          )}
        </div>

        {/* Custom Reminder Schedule */}
        <aside className="lg:col-span-4">
          <Card className="space-y-5 p-6">
            <div>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                Custom Reminder Schedule
              </h2>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                Choose when Recipio alerts you before a deadline.
              </p>
            </div>

            <div className="space-y-2.5">
              {scheduleRows.map((row) => {
                const checked = schedule[row.key];
                return (
                  <label
                    key={row.key}
                    className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[var(--border-header)] px-3.5 py-3 transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="text-[14px] font-medium text-[var(--text-primary)]">
                      {row.label}
                    </span>
                    <Checkbox.Root
                      checked={checked}
                      onCheckedChange={(val) =>
                        setSchedule((prev) => ({ ...prev, [row.key]: Boolean(val) }))
                      }
                      className={cn(
                        "flex size-4 items-center justify-center rounded-[5px] border transition-colors",
                        checked
                          ? "border-[#1a472a] bg-[#1a472a] text-white"
                          : "border-[var(--border-input)] bg-[var(--bg-surface)]"
                      )}
                    >
                      <Checkbox.Indicator>
                        <Check size={12} strokeWidth={3} />
                      </Checkbox.Indicator>
                    </Checkbox.Root>
                  </label>
                );
              })}
            </div>

            <div className="border-t border-[var(--border-divider)] pt-4">
              <label
                htmlFor="custom-reminder-date"
                className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
              >
                Custom Reminder Date
              </label>
              <input
                id="custom-reminder-date"
                type="date"
                value={schedule.customDate}
                onChange={(e) => setSchedule((prev) => ({ ...prev, customDate: e.target.value }))}
                className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
              />
            </div>

            <Button
              variant="primary"
              size="md"
              className="w-full"
              onClick={() => updateReminderSchedule(schedule)}
            >
              Save Reminder Preferences
            </Button>

            <div className="space-y-3 border-t border-[var(--border-divider)] pt-4">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                    <BellRing size={14} className="text-[#00b571]" />
                    Browser Notifications
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {browserNotificationProvider.getStatus()}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium",
                    browserNotificationPermission === "granted"
                      ? "bg-[#d1fae5] text-[#1a472a]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                  )}
                >
                  {browserNotificationPermission}
                </span>
              </div>

              {browserNotificationPermission === "granted" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => void sendTestBrowserNotification()}
                >
                  Send Test Browser Alert
                </Button>
              ) : browserNotificationPermission === "default" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => void enableBrowserNotifications()}
                >
                  Enable Browser Alerts
                </Button>
              ) : null}

              <p className="rounded-[8px] bg-[var(--bg-subtle)] p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                <strong>Local mode notice:</strong> Browser alerts fire only while Recipio is open.{" "}
                Email alerts: {emailNotificationProviderStub.getStatus()}.
              </p>
            </div>
          </Card>
        </aside>
      </section>

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create Reminder"
        description="Save a custom warranty or return reminder to Supabase."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTitle.trim() || !newReceiptId || !newDate) {
              toast.error("Please fill in title, receipt, and date");
              return;
            }
            void createReminder({
              receiptId: newReceiptId,
              title: newTitle,
              description: newDesc,
              reminderType: newType,
              scheduledAt: newDate,
            }).then(() => {
              setCreateOpen(false);
              setNewTitle("");
              setNewDesc("");
            });
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Linked Receipt
            </label>
            <select
              value={newReceiptId}
              onChange={(e) => setNewReceiptId(e.target.value)}
              className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[14px]"
            >
              {purchases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.productName} ({p.vendor})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Reminder Title
            </label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Check MacBook warranty before expiry"
              className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                Type
              </label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as "warranty" | "returns" | "custom")}
                className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[14px]"
              >
                <option value="warranty">Warranty</option>
                <option value="returns">Returns</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                Reminder Date
              </label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px]"
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Save Reminder
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
