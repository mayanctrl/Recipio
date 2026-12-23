/**
 * Pure Reminder Generation, Deduplication & Lifecycle Engine.
 *
 * Responsibilities:
 * - Generate warranty expiration reminders from configured milestone intervals (30d/7d/3d/1d/custom).
 * - Generate return-deadline reminders for active/closing/overdue return windows.
 * - Prevent duplicate reminders via deterministic IDs:
 *     `${category}:${purchaseId}:${milestoneKey}:${dueDate}`
 * - Preserve user state (completed / dismissed / browserNotifiedAt) across re-syncs.
 * - Convert ReminderRecords cleanly into in-app NotificationItems without clobbering system alerts.
 */

import type {
  AppPreferences,
  NotificationItem,
  Purchase,
  ReminderRecord,
} from "@/types/recipio";
import { diffCalendarDays, formatLocalTimestamp, getTodayISODate, isValidISODate } from "@/utils/dateUtils";
import { evaluateReturnWindow, evaluateWarranty } from "@/warranty/warrantyEngine";

export interface SyncRemindersResult {
  reminders: ReminderRecord[];
  /** Newly created reminders that were NOT present before this sync. */
  newlyCreated: ReminderRecord[];
  /** Active (non-completed, non-dismissed) upcoming reminders. */
  upcoming: ReminderRecord[];
  /** Active overdue reminders (dueDate passed). */
  overdue: ReminderRecord[];
}

function makeReminderId(
  category: "warranty" | "returns",
  purchaseId: string,
  milestoneKey: string,
  dueDate: string
): string {
  return `${category}:${purchaseId}:${milestoneKey}:${dueDate}`;
}

function formatReadableDate(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(parts[2]).padStart(2, "0")} ${months[parts[1] - 1] ?? parts[1]} ${parts[0]}`;
}

/**
 * Resolves which warranty milestone bucket (if any) applies for a given `daysRemaining`.
 * Uses the user's configured interval toggles.
 */
function pickWarrantyMilestone(
  daysRemaining: number,
  enabledIntervals: number[]
): { key: string; threshold: number } | null {
  if (daysRemaining <= 0) {
    return { key: "overdue", threshold: 0 };
  }

  // Sort ascending so we pick the tightest matching threshold (e.g., 5 days left -> 7d, not 30d)
  const sorted = [...enabledIntervals].sort((a, b) => a - b);
  for (const threshold of sorted) {
    if (daysRemaining <= threshold) {
      return { key: `${threshold}d`, threshold };
    }
  }
  return null;
}

/**
 * Generates and reconciles reminders against stored purchases and user preferences.
 * Guarantees idempotency: running twice on the same day produces zero duplicates.
 */
export function syncReminders(
  purchases: Purchase[],
  existingReminders: ReminderRecord[],
  preferences: Pick<AppPreferences, "notifications" | "reminderSchedule">,
  referenceDate: string = getTodayISODate()
): SyncRemindersResult {
  const existingById = new Map<string, ReminderRecord>();
  for (const r of existingReminders) {
    existingById.set(r.id, r);
  }

  const nowIso = new Date().toISOString();
  const enabledIntervals: number[] = [];
  if (preferences.reminderSchedule.days30) enabledIntervals.push(30);
  if (preferences.reminderSchedule.days7) enabledIntervals.push(7);
  if (preferences.reminderSchedule.days3) enabledIntervals.push(3);
  if (preferences.reminderSchedule.days1) enabledIntervals.push(1);

  const customDate = isValidISODate(preferences.reminderSchedule.customDate)
    ? preferences.reminderSchedule.customDate
    : "";

  const generatedById = new Map<string, ReminderRecord>();
  const newlyCreated: ReminderRecord[] = [];

  const upsert = (candidate: Omit<ReminderRecord, "createdAt" | "updatedAt">) => {
    // Guard against duplicate generation inside the same run
    if (generatedById.has(candidate.id)) return;

    const prev = existingById.get(candidate.id);
    if (prev) {
      // Preserve terminal user actions (completed / dismissed) & notification history
      const preservedStatus =
        prev.status === "completed" || prev.status === "dismissed"
          ? prev.status
          : candidate.status;

      generatedById.set(candidate.id, {
        ...prev,
        ...candidate,
        status: preservedStatus,
        browserNotifiedAt: prev.browserNotifiedAt,
        completedAt: prev.completedAt,
        dismissedAt: prev.dismissedAt,
        createdAt: prev.createdAt,
        updatedAt: nowIso,
      });
    } else {
      const created: ReminderRecord = {
        ...candidate,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      generatedById.set(created.id, created);
      newlyCreated.push(created);
    }
  };

  for (const purchase of purchases) {
    // 1. Warranty reminders
    if (preferences.notifications.warrantyReminders) {
      const w = evaluateWarranty(purchase, referenceDate);
      if (w.hasWarranty && w.isValid && w.expiryDate) {
        if (w.isExpired && w.daysOverdue <= 60) {
          // Surface recent expired warranties (last 60 days) as overdue reminders
          const id = makeReminderId("warranty", purchase.id, "overdue", w.expiryDate);
          upsert({
            id,
            purchaseId: purchase.id,
            productName: purchase.productName,
            category: "warranty",
            milestoneKey: "overdue",
            dueDate: w.expiryDate,
            triggerDate: w.expiryDate,
            daysRemaining: -w.daysOverdue,
            status: "overdue",
            title:
              w.daysOverdue === 0
                ? `${purchase.productName} warranty expires today`
                : `${purchase.productName} warranty expired ${w.daysOverdue} day${w.daysOverdue === 1 ? "" : "s"} ago`,
            description: `${purchase.warrantyProvider || purchase.vendor} coverage ended on ${formatReadableDate(
              w.expiryDate
            )}.`,
            urgent: w.daysOverdue <= 7,
          });
        } else if (!w.isExpired) {
          const milestone = pickWarrantyMilestone(w.daysRemaining, enabledIntervals);
          if (milestone) {
            const id = makeReminderId("warranty", purchase.id, milestone.key, w.expiryDate);
            upsert({
              id,
              purchaseId: purchase.id,
              productName: purchase.productName,
              category: "warranty",
              milestoneKey: milestone.key,
              dueDate: w.expiryDate,
              triggerDate: referenceDate,
              daysRemaining: w.daysRemaining,
              status: "upcoming",
              title:
                w.daysRemaining === 1
                  ? `${purchase.productName} warranty expires tomorrow`
                  : `${purchase.productName} warranty expires in ${w.daysRemaining} days`,
              description: `${purchase.warrantyProvider || purchase.vendor} coverage ends on ${formatReadableDate(
                w.expiryDate
              )}. Keep your receipt ready for claims.`,
              urgent: w.daysRemaining <= 7,
            });
          }
        }

        // Custom user reminder date (if set and matches or precedes warranty expiry)
        if (customDate && customDate <= w.expiryDate && diffCalendarDays(referenceDate, customDate) === 0) {
          const id = makeReminderId("warranty", purchase.id, "custom", customDate);
          upsert({
            id,
            purchaseId: purchase.id,
            productName: purchase.productName,
            category: "warranty",
            milestoneKey: "custom",
            dueDate: w.expiryDate,
            triggerDate: customDate,
            daysRemaining: w.daysRemaining,
            status: w.isExpired ? "overdue" : "upcoming",
            title: `Custom reminder: ${purchase.productName}`,
            description: `Scheduled check for ${purchase.vendor} warranty (expires ${formatReadableDate(
              w.expiryDate
            )}).`,
            urgent: false,
          });
        }
      }
    }

    // 2. Return-window reminders
    if (preferences.notifications.returnAlerts) {
      const r = evaluateReturnWindow(purchase, referenceDate);
      if (r.hasReturnWindow && r.isValid && r.returnDeadline) {
        if (r.isEligible) {
          // Notify for open return windows closing within 7 days (or always if closing_soon)
          const alertThreshold = preferences.reminderSchedule.days7 ? 7 : 3;
          if (r.daysRemaining <= alertThreshold || r.status === "closing_soon") {
            const milestoneKey =
              r.daysRemaining === 0
                ? "0d"
                : r.daysRemaining === 1
                ? "1d"
                : r.daysRemaining <= 3
                ? "3d"
                : "7d";
            const id = makeReminderId("returns", purchase.id, milestoneKey, r.returnDeadline);
            upsert({
              id,
              purchaseId: purchase.id,
              productName: purchase.productName,
              category: "returns",
              milestoneKey,
              dueDate: r.returnDeadline,
              triggerDate: referenceDate,
              daysRemaining: r.daysRemaining,
              status: "upcoming",
              title:
                r.daysRemaining === 0
                  ? `${purchase.productName} return window closes today`
                  : r.daysRemaining === 1
                  ? `${purchase.productName} return window closes tomorrow`
                  : `${purchase.productName} return window closes in ${r.daysRemaining} days`,
              description: `${purchase.vendor} return eligibility expires on ${formatReadableDate(
                r.returnDeadline
              )}.`,
              urgent: r.daysRemaining <= 2,
            });
          }
        } else if (r.daysOverdue <= 14) {
          // Recently missed return windows surfaced as overdue for 14 days
          const id = makeReminderId("returns", purchase.id, "overdue", r.returnDeadline);
          upsert({
            id,
            purchaseId: purchase.id,
            productName: purchase.productName,
            category: "returns",
            milestoneKey: "overdue",
            dueDate: r.returnDeadline,
            triggerDate: r.returnDeadline,
            daysRemaining: -r.daysOverdue,
            status: "overdue",
            title: `${purchase.productName} return window closed`,
            description: `${purchase.vendor} return deadline passed on ${formatReadableDate(
              r.returnDeadline
            )}.`,
            urgent: false,
          });
        }
      }
    }
  }

  // Keep historical completed/dismissed reminders for existing purchases so they never regenerate
  const validPurchaseIds = new Set(purchases.map((p) => p.id));
  for (const prev of existingReminders) {
    if (
      !generatedById.has(prev.id) &&
      validPurchaseIds.has(prev.purchaseId) &&
      (prev.status === "completed" || prev.status === "dismissed")
    ) {
      generatedById.set(prev.id, prev);
    }
  }

  const all = Array.from(generatedById.values()).sort((a, b) => {
    // Urgent active upcoming first, then closest due date, then completed/dismissed
    const rank = (s: ReminderRecord["status"]) =>
      s === "upcoming" ? 0 : s === "overdue" ? 1 : 2;
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return a.daysRemaining - b.daysRemaining;
  });

  const upcoming = all.filter((r) => r.status === "upcoming");
  const overdue = all.filter((r) => r.status === "overdue");

  return { reminders: all, newlyCreated, upcoming, overdue };
}

/** Updates a reminder's status to completed or dismissed cleanly. */
export function setReminderStatus(
  reminders: ReminderRecord[],
  reminderId: string,
  status: "completed" | "dismissed"
): ReminderRecord[] {
  const nowIso = new Date().toISOString();
  return reminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          status,
          completedAt: status === "completed" ? nowIso : r.completedAt,
          dismissedAt: status === "dismissed" ? nowIso : r.dismissedAt,
          updatedAt: nowIso,
        }
      : r
  );
}

/**
 * Reconciles generated reminders into the in-app NotificationItem list while:
 * - Preventing duplicates (keyed by `reminderId`)
 * - Preserving manual/system notifications
 * - Preserving user's `read` flag on existing reminder notifications
 * - Hiding dismissed reminders from the active feed
 */
export function mergeRemindersIntoNotifications(
  existingNotifications: NotificationItem[],
  reminders: ReminderRecord[]
): NotificationItem[] {
  const systemAndManual = existingNotifications.filter((n) => !n.isAutoReminder);
  const existingAutoByReminderId = new Map<string, NotificationItem>();

  for (const n of existingNotifications) {
    if (n.isAutoReminder && n.reminderId) {
      existingAutoByReminderId.set(n.reminderId, n);
    }
  }

  const activeReminders = reminders.filter((r) => r.status !== "dismissed");
  const nowLabel = formatLocalTimestamp();

  const mergedAuto: NotificationItem[] = activeReminders.map((r) => {
    const prev = existingAutoByReminderId.get(r.id);
    const isDone = r.status === "completed";
    return {
      id: prev?.id ?? `rem-notif-${r.id}`,
      reminderId: r.id,
      reminderStatus: r.status,
      isAutoReminder: true,
      dueDate: r.dueDate,
      title: r.title,
      description: r.description,
      timestamp: prev?.timestamp ?? nowLabel,
      category: r.category,
      read: isDone ? true : prev?.read ?? false,
      relatedPurchaseId: r.purchaseId,
      relatedProductName: r.productName,
      actionType: "view",
      urgent: isDone ? false : r.urgent,
    };
  });

  // Sort urgent unread reminders near the top, followed by system alerts
  const combined = [...mergedAuto, ...systemAndManual];
  return combined.sort((a, b) => {
    if (a.isAutoReminder && b.isAutoReminder) {
      const aDone = a.reminderStatus === "completed" ? 1 : 0;
      const bDone = b.reminderStatus === "completed" ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      if ((a.urgent ? 0 : 1) !== (b.urgent ? 0 : 1)) return a.urgent ? -1 : 1;
      return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
    }
    return 0;
  });
}
