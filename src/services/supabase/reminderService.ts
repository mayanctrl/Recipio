import { supabase } from "@/lib/supabaseClient";
import type { Purchase, ReminderRecord, ReminderStatus } from "@/types/recipio";
import type { DbReminder } from "@/types/supabase";
import { diffCalendarDays, getTodayISODate } from "@/utils/dateUtils";

export interface CreateReminderInput {
  receiptId: string;
  warrantyId?: string | null;
  returnPolicyId?: string | null;
  title: string;
  description?: string;
  reminderType: "warranty" | "returns" | "custom";
  scheduledAt: string; // ISO date or timestamptz
}

function toScheduledIso(dateOrIso: string): string {
  if (!dateOrIso) return new Date().toISOString();
  return dateOrIso.includes("T") ? dateOrIso : `${dateOrIso}T09:00:00Z`;
}

function mapDbReminderToRecord(row: DbReminder, purchasesById: Map<string, Purchase>): ReminderRecord {
  const dueDate = row.scheduled_at ? row.scheduled_at.slice(0, 10) : getTodayISODate();
  const today = getTodayISODate();
  const daysRemaining = diffCalendarDays(today, dueDate) ?? 0;

  let status: ReminderStatus = "upcoming";
  if (row.status === "completed" || row.is_completed) {
    status = "completed";
  } else if (row.status === "dismissed") {
    status = "dismissed";
  } else if (daysRemaining < 0) {
    status = "overdue";
  }

  const purchase = purchasesById.get(row.receipt_id);
  const category = row.reminder_type === "returns" ? "returns" : "warranty";

  return {
    id: row.id,
    dedupeKey: `${category}:${row.receipt_id}:${dueDate}`,
    purchaseId: row.receipt_id,
    warrantyId: row.warranty_id,
    returnPolicyId: row.return_policy_id,
    productName: purchase?.productName ?? row.title,
    category,
    milestoneKey: row.reminder_type,
    dueDate,
    triggerDate: dueDate,
    daysRemaining,
    status,
    title: row.title,
    description: row.description ?? "",
    urgent: status !== "completed" && daysRemaining <= 7,
    completedAt: row.completed_at ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
    updatedAt: row.updated_at ?? new Date().toISOString(),
  };
}

export const reminderService = {
  async listReminders(userId: string, purchases: Purchase[]): Promise<ReminderRecord[]> {
    const { data, error } = await supabase
      .from("reminders")
      .select("*")
      .eq("user_id", userId)
      .order("scheduled_at", { ascending: true });

    if (error) throw new Error(`Failed to fetch reminders: ${error.message}`);
    const byId = new Map(purchases.map((p) => [p.id, p]));
    return ((data ?? []) as DbReminder[]).map((row) => mapDbReminderToRecord(row, byId));
  },

  async createReminder(
    userId: string,
    input: CreateReminderInput,
    purchases: Purchase[]
  ): Promise<ReminderRecord> {
    const payload = {
      user_id: userId,
      receipt_id: input.receiptId,
      warranty_id: input.warrantyId ?? null,
      return_policy_id: input.returnPolicyId ?? null,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      reminder_type: input.reminderType,
      scheduled_at: toScheduledIso(input.scheduledAt),
    };

    const { data, error } = await supabase
      .from("reminders")
      .insert(payload)
      .select("*")
      .single();

    if (error) throw new Error(`Failed to create reminder: ${error.message}`);
    const byId = new Map(purchases.map((p) => [p.id, p]));
    return mapDbReminderToRecord(data as DbReminder, byId);
  },

  async updateReminder(
    userId: string,
    reminderId: string,
    patch: { title?: string; description?: string; scheduledAt?: string }
  ): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title.trim();
    if (patch.description !== undefined) payload.description = patch.description.trim() || null;
    if (patch.scheduledAt !== undefined) payload.scheduled_at = toScheduledIso(patch.scheduledAt);

    const { error } = await supabase
      .from("reminders")
      .update(payload)
      .eq("id", reminderId)
      .eq("user_id", userId);

    if (error) throw new Error(`Failed to update reminder: ${error.message}`);
  },

  async markReminderCompleted(userId: string, reminderId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    // Try updating `status` + `is_completed` + `completed_at`; fall back cleanly if optional columns differ
    const { error } = await supabase
      .from("reminders")
      .update({ status: "completed", is_completed: true, completed_at: nowIso })
      .eq("id", reminderId)
      .eq("user_id", userId);

    if (!error) return;

    if (/column .* does not exist/i.test(error.message)) {
      const { error: fallbackErr } = await supabase
        .from("reminders")
        .update({ status: "completed" })
        .eq("id", reminderId)
        .eq("user_id", userId);
      if (fallbackErr && /column .* does not exist/i.test(fallbackErr.message)) {
        // If `reminders` table has no status column, delete completed reminder or let UI track
        return;
      }
      if (fallbackErr) throw new Error(`Failed to complete reminder: ${fallbackErr.message}`);
      return;
    }

    throw new Error(`Failed to complete reminder: ${error.message}`);
  },

  async deleteReminder(userId: string, reminderId: string): Promise<void> {
    await supabase
      .from("notifications")
      .delete()
      .eq("reminder_id", reminderId)
      .eq("user_id", userId);

    const { error } = await supabase
      .from("reminders")
      .delete()
      .eq("id", reminderId)
      .eq("user_id", userId);

    if (error) throw new Error(`Failed to delete reminder: ${error.message}`);
  },
};
