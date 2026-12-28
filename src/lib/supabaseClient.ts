import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function getEnvValidationError(url: unknown, key: unknown): string | null {
  const missing: string[] = [];
  if (typeof url !== "string" || !url.trim() || url.includes("your-project-ref")) {
    missing.push("VITE_SUPABASE_URL");
  }
  if (typeof key !== "string" || !key.trim() || key.includes("your-supabase")) {
    missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");
  }

  if (missing.length > 0) {
    return (
      `Missing or invalid environment variable(s): ${missing.join(", ")}. ` +
      `Add them in Vercel Project Settings -> Environment Variables (Production) or your local .env file, then redeploy.`
    );
  }

  try {
    const parsed = new URL((url as string).trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "VITE_SUPABASE_URL must be a valid HTTP or HTTPS URL.";
    }
  } catch {
    return "VITE_SUPABASE_URL must be a valid HTTP or HTTPS URL.";
  }

  return null;
}

export const supabaseEnvError: string | null = getEnvValidationError(rawUrl, rawKey);
export const isSupabaseConfigured = supabaseEnvError === null;

if (supabaseEnvError) {
  console.error(`[Recipio Supabase Configuration Error] ${supabaseEnvError}`);
}

const unconfiguredProxy = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    throw new Error(
      `[Recipio Supabase] Cannot access "supabase.${String(prop)}" because Supabase is not configured. ${supabaseEnvError ?? ""}`
    );
  },
});

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient((rawUrl as string).trim(), (rawKey as string).trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : unconfiguredProxy;
