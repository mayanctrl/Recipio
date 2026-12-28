import { supabase } from "@/lib/supabaseClient";
import type { NotificationCategory, NotificationItem } from "@/types/recipio";
import type { DbNotification } from "@/types/supabase";
import { formatLocalTimestamp } from "@/utils/dateUtils";

function normalizeCategory(raw: string | null | undefined): NotificationCategory {
  if (raw === "warranty" || raw === "returns") return raw;
  return "system";
}

function mapDbNotification(row: DbNotification): NotificationItem {
  const ts = row.created_at ? formatLocalTimestamp(new Date(row.created_at)) : formatLocalTimestamp();
  return {
    id: row.id,
    title: row.title,
    description: row.message ?? "",
    timestamp: ts,
    category: normalizeCategory(row.notification_type),
    read: Boolean(row.is_read),
    reminderId: row.reminder_id ?? undefined,
    actionType: "view",
  };
}

export const notificationService = {
  async listNotifications(userId: string): Promise<NotificationItem[]> {
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("id", { ascending: false });

    if (error) throw new Error(`Failed to fetch notifications: ${error.message}`);
    return ((data ?? []) as DbNotification[]).map(mapDbNotification);
  },

  async createNotification(
    userId: string,
    input: {
      title: string;
      message: string;
      notificationType: NotificationCategory;
      reminderId?: string | null;
    }
  ): Promise<NotificationItem> {
    const { data, error } = await supabase
      .from("notifications")
      .insert({
        user_id: userId,
        reminder_id: input.reminderId ?? null,
        title: input.title,
        message: input.message,
        notification_type: input.notificationType,
        is_read: false,
      })
      .select("*")
      .single();

    if (error) throw new Error(`Failed to create notification: ${error.message}`);
    return mapDbNotification(data as DbNotification);
  },

  async markRead(userId: string, notificationId: string): Promise<void> {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("id", notificationId)
      .eq("user_id", userId);

    if (error) throw new Error(`Failed to mark notification read: ${error.message}`);
  },

  async markAllRead(userId: string): Promise<void> {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("is_read", false);

    if (error) throw new Error(`Failed to mark all notifications read: ${error.message}`);
  },

  async deleteNotification(userId: string, notificationId: string): Promise<void> {
    const { error } = await supabase
      .from("notifications")
      .delete()
      .eq("id", notificationId)
      .eq("user_id", userId);

    if (error) throw new Error(`Failed to delete notification: ${error.message}`);
  },

  async clearRead(userId: string): Promise<void> {
    const { error } = await supabase
      .from("notifications")
      .delete()
      .eq("user_id", userId)
      .eq("is_read", true);

    if (error) throw new Error(`Failed to clear read notifications: ${error.message}`);
  },
};
