import { supabase } from "@/lib/supabaseClient";
import type {
  AppPreferences,
  CurrencyCode,
  DateFormatOption,
  ThemeMode,
  UserProfile,
} from "@/types/recipio";
import type { DbProfile, DbUserSettings } from "@/types/supabase";

/**
 * Default preferences used ONLY when a genuinely new user has no row in `public.user_settings`.
 * Existing users' saved preferences are always preserved and never overwritten on login.
 */
export const DEFAULT_NEW_USER_PREFERENCES: AppPreferences = {
  theme: "dark",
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

const inFlightSettingsByUser = new Map<string, Promise<AppPreferences>>();
const inFlightProfileByUser = new Map<string, Promise<UserProfile>>();

function mapReminderDaysToSchedule(
  daysBefore: number | null | undefined,
  prevSchedule?: AppPreferences["reminderSchedule"]
): AppPreferences["reminderSchedule"] {
  const days = Number(daysBefore ?? 30);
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
  return 30;
}

export const settingsService = {
  async getProfile(userId: string, fallbackEmail: string): Promise<UserProfile> {
    if (!userId) {
      throw new Error("Authenticated user ID is required to load profile.");
    }

    const existingPromise = inFlightProfileByUser.get(userId);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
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
        const fallbackName = fallbackEmail.split("@")[0] || "Recipio User";
        const { error: upsertErr } = await supabase
          .from("profiles")
          .upsert(
            { id: userId, full_name: fallbackName },
            { onConflict: "id", ignoreDuplicates: true }
          );

        if (upsertErr) {
          throw new Error(`Failed to initialize profile: ${upsertErr.message}`);
        }

        const { data: created, error: fetchErr } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", userId)
          .single();

        if (fetchErr || !created) {
          throw new Error(`Failed to fetch initialized profile: ${fetchErr?.message ?? "No row returned"}`);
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
    })().finally(() => {
      inFlightProfileByUser.delete(userId);
    });

    inFlightProfileByUser.set(userId, promise);
    return promise;
  },

  async updateProfile(userId: string, profile: UserProfile): Promise<void> {
    if (!userId) {
      throw new Error("Authenticated user ID is required to update profile.");
    }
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

  /**
   * Fetches settings for an authenticated user.
   * - Deduplicates concurrent calls for the same `userId`.
   * - Preserves existing settings without overwriting.
   * - For genuinely new users (no row), inserts defaults once using `onConflict: "user_id"`
   *   with `ignoreDuplicates: true`, then fetches the resulting row.
   */
  async getSettings(userId: string): Promise<AppPreferences> {
    if (!userId) {
      throw new Error("Authenticated user ID is required to load user settings.");
    }

    const existingPromise = inFlightSettingsByUser.get(userId);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      const { data, error } = await supabase
        .from("user_settings")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to load user settings: ${error.message}`);
      }

      if (data) {
        return this.mapRowToPreferences(data as DbUserSettings);
      }

      // Genuinely new user: create default settings once without overwriting if a concurrent request raced
      const defaultPayload = {
        user_id: userId,
        currency: DEFAULT_NEW_USER_PREFERENCES.currency,
        date_format: DEFAULT_NEW_USER_PREFERENCES.dateFormat,
        theme: DEFAULT_NEW_USER_PREFERENCES.theme,
        notifications_enabled: true,
        email_notifications: DEFAULT_NEW_USER_PREFERENCES.notifications.emailNotifications,
        browser_notifications: Boolean(DEFAULT_NEW_USER_PREFERENCES.notifications.browserNotifications),
        reminder_days_before: 30,
      };

      const { error: upsertErr } = await supabase
        .from("user_settings")
        .upsert(defaultPayload, { onConflict: "user_id", ignoreDuplicates: true });

      if (upsertErr) {
        throw new Error(`Failed to create default user settings: ${upsertErr.message}`);
      }

      const { data: fetched, error: fetchErr } = await supabase
        .from("user_settings")
        .select("*")
        .eq("user_id", userId)
        .single();

      if (fetchErr || !fetched) {
        throw new Error(
          `Failed to fetch newly created user settings: ${fetchErr?.message ?? "No row returned"}`
        );
      }

      return this.mapRowToPreferences(fetched as DbUserSettings);
    })().finally(() => {
      inFlightSettingsByUser.delete(userId);
    });

    inFlightSettingsByUser.set(userId, promise);
    return promise;
  },

  mapRowToPreferences(row: DbUserSettings): AppPreferences {
    const validTheme: ThemeMode =
      row.theme === "light" || row.theme === "dark" || row.theme === "system"
        ? row.theme
        : DEFAULT_NEW_USER_PREFERENCES.theme;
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
    if (!userId) {
      throw new Error("Authenticated user ID is required to save user settings.");
    }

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

    const { error } = await supabase
      .from("user_settings")
      .upsert(payload, { onConflict: "user_id" });

    if (error) {
      throw new Error(`Failed to save user settings: ${error.message}`);
    }
  },
};
