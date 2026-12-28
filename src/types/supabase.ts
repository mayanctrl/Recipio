/**
 * TypeScript representations of Recipio's 9 Supabase PostgreSQL tables.
 * Matches the user's Supabase ER diagram as the source of truth.
 */

export interface DbProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbUserSettings {
  id: string;
  user_id: string;
  currency: string;
  date_format: string;
  theme: string;
  notifications_enabled: boolean;
  email_notifications: boolean;
  browser_notifications: boolean;
  reminder_days_before: number;
  created_at: string;
  updated_at: string;
}

export interface DbCategory {
  id: string;
  user_id: string | null;
  name: string;
  icon?: string | null;
  color?: string | null;
  is_default?: boolean | null;
  created_at?: string;
}

export interface DbReceipt {
  id: string;
  user_id: string;
  merchant_name: string;
  purchase_date: string; // YYYY-MM-DD
  total_amount: number;
  currency: string;
  invoice_number: string | null;
  receipt_image_path: string | null;
  file_type: string | null;
  payment_method: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  discount_amount: number | null;
  ocr_raw_text: string | null;
  ocr_data: Record<string, unknown> | null;
  notes: string | null;
  status: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbReceiptItem {
  id: string;
  receipt_id: string;
  user_id: string;
  category_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number | null;
  total_price: number | null;
  created_at?: string;
}

export interface DbWarranty {
  id: string;
  user_id: string;
  receipt_id: string;
  receipt_item_id: string | null;
  warranty_name: string | null;
  warranty_provider: string | null;
  start_date: string | null; // YYYY-MM-DD
  end_date: string | null; // YYYY-MM-DD
  duration_months: number;
  status: string | null;
  terms: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbReturnPolicy {
  id: string;
  user_id: string;
  receipt_id: string;
  receipt_item_id: string | null;
  return_period_days: number | null;
  purchase_date: string | null; // YYYY-MM-DD
  return_deadline: string | null; // YYYY-MM-DD
  status: string | null;
  return_conditions: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DbReminder {
  id: string;
  user_id: string;
  receipt_id: string;
  warranty_id: string | null;
  return_policy_id: string | null;
  title: string;
  description: string | null;
  reminder_type: string; // "warranty" | "returns" | "custom"
  scheduled_at: string; // ISO timestamptz
  status?: string | null; // "upcoming" | "overdue" | "completed" | "dismissed"
  is_completed?: boolean | null;
  completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DbNotification {
  id: string;
  user_id: string;
  reminder_id: string | null;
  title: string;
  message: string | null;
  notification_type: string; // "warranty" | "returns" | "system"
  is_read: boolean;
  read_at: string | null;
  created_at?: string;
}
