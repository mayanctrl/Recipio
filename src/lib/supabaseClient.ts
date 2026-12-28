import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function validateSupabaseEnv(url: unknown, key: unknown): asserts url is string {
  const missing: string[] = [];
  if (typeof url !== "string" || !url.trim() || url.includes("your-project-ref")) {
    missing.push("VITE_SUPABASE_URL");
  }
  if (typeof key !== "string" || !key.trim() || key.includes("your-supabase")) {
    missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");
  }

  if (missing.length > 0) {
    throw new Error(
      `[Recipio Supabase] Missing or invalid environment variable(s): ${missing.join(", ")}. ` +
        `Create a .env file in the project root based on .env.example and restart the dev server.`
    );
  }

  try {
    const parsed = new URL(url as string);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Invalid protocol");
    }
  } catch {
    throw new Error(
      `[Recipio Supabase] VITE_SUPABASE_URL must be a valid HTTP/HTTPS URL.`
    );
  }
}

validateSupabaseEnv(supabaseUrl, supabasePublishableKey);

export const supabase: SupabaseClient = createClient(
  supabaseUrl.trim(),
  (supabasePublishableKey as string).trim(),
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
