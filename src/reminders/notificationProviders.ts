/**
 * Notification Provider Interfaces & Local Adapters.
 *
 * Architecture note:
 * This module cleanly separates WHERE a reminder is delivered from HOW reminders
 * are generated (`reminderEngine.ts`).
 *
 * What works locally right now:
 * - InAppNotificationProvider: delivers notifications to the React Reminders page.
 * - BrowserNotificationProvider: uses the browser Web Notifications API while
 *   the app tab is open (with proper permission handling).
 *
 * What requires a future hosted backend:
 * - Reliable background scheduling when the browser tab/app is closed.
 * - Actual Email delivery (requires Supabase Edge Functions + SMTP/Resend API
 *   + Supabase Cron scheduled trigger).
 */

import type { BrowserPermissionState, ReminderRecord } from "@/types/recipio";

export interface ProviderDeliveryResult {
  delivered: boolean;
  provider: "in_app" | "browser" | "email";
  reason?: string;
}

/** Common provider interface — future Email/Push/SMS providers implement this contract. */
export interface NotificationProvider {
  readonly id: "in_app" | "browser" | "email";
  isAvailable(): boolean;
  getStatus(): string;
  send(reminder: ReminderRecord): Promise<ProviderDeliveryResult>;
}

/** Queries current Web Notifications API permission safely. */
export function getBrowserNotificationPermission(): BrowserPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

/** Requests browser notification permission from a user gesture. */
export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

/** Delivers reminders via the native Browser Web Notifications API while the tab is open. */
export class BrowserNotificationProvider implements NotificationProvider {
  public readonly id = "browser" as const;

  public isAvailable(): boolean {
    return getBrowserNotificationPermission() === "granted";
  }

  public getStatus(): string {
    const perm = getBrowserNotificationPermission();
    if (perm === "unsupported") return "Not supported by this browser";
    if (perm === "granted") return "Enabled (active while tab is open)";
    if (perm === "denied") return "Blocked in browser settings";
    return "Permission not requested yet";
  }

  public async send(reminder: ReminderRecord): Promise<ProviderDeliveryResult> {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return { delivered: false, provider: "browser", reason: "Notifications API unavailable" };
    }
    if (Notification.permission !== "granted") {
      return { delivered: false, provider: "browser", reason: `Permission is "${Notification.permission}"` };
    }

    try {
      const notif = new Notification(reminder.title, {
        body: reminder.description,
        tag: reminder.id, // Browser-level dedupe guard
        icon: "/icon-192.png",
        badge: "/favicon-32x32.png",
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
      return { delivered: true, provider: "browser" };
    } catch (err) {
      return {
        delivered: false,
        provider: "browser",
        reason: err instanceof Error ? err.message : "Failed to display browser notification",
      };
    }
  }
}

/**
 * Placeholder contract for future email notifications (Supabase Edge Function + Resend/SMTP).
 * Deliberately refuses to fake successful email delivery.
 */
export class EmailNotificationProviderStub implements NotificationProvider {
  public readonly id = "email" as const;

  public isAvailable(): boolean {
    return false;
  }

  public getStatus(): string {
    return "Unavailable in local mode (requires hosted backend + email provider)";
  }

  public async send(_reminder: ReminderRecord): Promise<ProviderDeliveryResult> {
    return {
      delivered: false,
      provider: "email",
      reason: "Email delivery is not configured yet. Connect a Supabase Edge Function email provider later.",
    };
  }
}

/**
 * Contract documenting how a future Supabase Cron / Edge Function scheduler
 * will sync and dispatch reminders server-side when the browser is closed.
 */
export interface BackendReminderSchedulerContract {
  syncUserReminders(userId: string): Promise<{ generated: number; dispatched: number }>;
  dispatchDueEmailReminders(referenceDate: string): Promise<{ sent: number; failed: number }>;
}

export const browserNotificationProvider = new BrowserNotificationProvider();
export const emailNotificationProviderStub = new EmailNotificationProviderStub();
