import { supabase } from "@/lib/supabaseClient";
import type {
  AppPreferences,
  CurrencyCode,
  DateFormatOption,
  ThemeMode,
  UserProfile,
} from "@/types/recipio";
import type { DbProfile, DbUserSettings } from "@/types/supabase";

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: "light",
  dateFormat: "DD MMM YYYY",
  currency: "INR",
  notifications: {
    emailNotifications: true,
    warrantyReminders: true,
    returnAlerts: true,
    browserNotifications: false,
  },
  reminderSchedule: {
    days30: true,
    days7: true,
    days3: true,
    days1: true,
    customDate: "",
  },
};

function mapReminderDaysToSchedule(
  daysBefore: number | null | undefined,
  prevSchedule?: AppPreferences["reminderSchedule"]
): AppPreferences["reminderSchedule"] {
  const days = Number(daysBefore ?? 7);
  return {
    days30: prevSchedule?.days30 ?? days >= 30,
    days7: prevSchedule?.days7 ?? days >= 7,
    days3: prevSchedule?.days3 ?? days >= 3,
    days1: prevSchedule?.days1 ?? days >= 1,
    customDate: prevSchedule?.customDate ?? "",
  };
}

function scheduleToReminderDaysBefore(schedule: AppPreferences["reminderSchedule"]): number {
  if (schedule.days30) return 30;
  if (schedule.days7) return 7;
  if (schedule.days3) return 3;
  if (schedule.days1) return 1;
  return 7;
}

export const settingsService = {
  async getProfile(userId: string, fallbackEmail: string): Promise<UserProfile> {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load profile: ${error.message}`);
    }

    const row = data as DbProfile | null;
    if (!row) {
      // Create profile row automatically if auth trigger didn't create one
      const fallbackName = fallbackEmail.split("@")[0] || "Recipio User";
      const { data: created, error: insertErr } = await supabase
        .from("profiles")
        .upsert({ id: userId, full_name: fallbackName }, { onConflict: "id" })
        .select("*")
        .single();

      if (insertErr) {
        return { fullName: fallbackName, email: fallbackEmail };
      }
      const createdRow = created as DbProfile;
      return {
        fullName: createdRow.full_name || fallbackName,
        email: fallbackEmail,
        avatarUrl: createdRow.avatar_url || undefined,
      };
    }

    return {
      fullName: row.full_name || fallbackEmail.split("@")[0] || "Recipio User",
      email: fallbackEmail,
      avatarUrl: row.avatar_url || undefined,
    };
  },

  async updateProfile(userId: string, profile: UserProfile): Promise<void> {
    const { error } = await supabase
      .from("profiles")
      .upsert(
        {
          id: userId,
          full_name: profile.fullName.trim(),
          avatar_url: profile.avatarUrl ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

    if (error) {
      throw new Error(`Failed to save profile: ${error.message}`);
    }
  },

  async getSettings(userId: string): Promise<AppPreferences> {
    const { data, error } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load user settings: ${error.message}`);
    }

    const row = data as DbUserSettings | null;
    if (!row) {
      // Insert baseline settings row for this user
      const { data: created, error: insertErr } = await supabase
        .from("user_settings")
        .insert({
          user_id: userId,
          currency: DEFAULT_PREFERENCES.currency,
          date_format: DEFAULT_PREFERENCES.dateFormat,
          theme: DEFAULT_PREFERENCES.theme,
          notifications_enabled: true,
          email_notifications: DEFAULT_PREFERENCES.notifications.emailNotifications,
          browser_notifications: Boolean(DEFAULT_PREFERENCES.notifications.browserNotifications),
          reminder_days_before: 7,
        })
        .select("*")
        .single();

      if (insertErr || !created) return DEFAULT_PREFERENCES;
      return this.mapRowToPreferences(created as DbUserSettings);
    }

    return this.mapRowToPreferences(row);
  },

  mapRowToPreferences(row: DbUserSettings): AppPreferences {
    const validTheme: ThemeMode =
      row.theme === "dark" || row.theme === "system" ? row.theme : "light";
    const validDateFormat: DateFormatOption =
      row.date_format === "DD/MM/YYYY" || row.date_format === "YYYY-MM-DD"
        ? row.date_format
        : "DD MMM YYYY";
    const validCurrency: CurrencyCode =
      row.currency === "USD" || row.currency === "EUR" || row.currency === "GBP"
        ? row.currency
        : "INR";

    const enabled = row.notifications_enabled ?? true;
    return {
      theme: validTheme,
      dateFormat: validDateFormat,
      currency: validCurrency,
      notifications: {
        emailNotifications: Boolean(row.email_notifications),
        warrantyReminders: enabled,
        returnAlerts: enabled,
        browserNotifications: Boolean(row.browser_notifications),
      },
      reminderSchedule: mapReminderDaysToSchedule(row.reminder_days_before),
    };
  },

  async saveSettings(userId: string, prefs: AppPreferences): Promise<void> {
    const payload = {
      user_id: userId,
      currency: prefs.currency,
      date_format: prefs.dateFormat,
      theme: prefs.theme,
      notifications_enabled:
        prefs.notifications.warrantyReminders || prefs.notifications.returnAlerts,
      email_notifications: prefs.notifications.emailNotifications,
      browser_notifications: Boolean(prefs.notifications.browserNotifications),
      reminder_days_before: scheduleToReminderDaysBefore(prefs.reminderSchedule),
      updated_at: new Date().toISOString(),
    };

    const { data: existing } = await supabase
      .from("user_settings")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabase
        .from("user_settings")
        .update(payload)
        .eq("id", existing.id);
      if (error) throw new Error(`Failed to update settings: ${error.message}`);
    } else {
      const { error } = await supabase.from("user_settings").insert(payload);
      if (error) throw new Error(`Failed to save settings: ${error.message}`);
    }
  },
};
