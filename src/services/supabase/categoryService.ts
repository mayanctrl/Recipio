import { supabase } from "@/lib/supabaseClient";
import type { CategoryRecord } from "@/types/recipio";
import type { DbCategory } from "@/types/supabase";

const DEFAULT_CATEGORY_NAMES = [
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
];

export const categoryService = {
  async listCategories(userId: string): Promise<CategoryRecord[]> {
    const { data, error } = await supabase
      .from("categories")
      .select("*")
      .or(`user_id.eq.${userId},user_id.is.null`)
      .order("name", { ascending: true });

    if (error) {
      throw new Error(`Failed to fetch categories: ${error.message}`);
    }

    const rows = (data ?? []) as DbCategory[];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      isDefault: row.user_id === null || Boolean(row.is_default),
    }));
  },

  /** Ensures the user has baseline categories if `categories` is empty for them. */
  async ensureDefaultCategories(userId: string): Promise<CategoryRecord[]> {
    const existing = await this.listCategories(userId);
    if (existing.length > 0) return existing;

    const payload = DEFAULT_CATEGORY_NAMES.map((name) => ({
      user_id: userId,
      name,
    }));

    const { data, error } = await supabase
      .from("categories")
      .insert(payload)
      .select("*");

    if (error) {
      // Non-fatal if RLS only allows global default categories or insert is restricted
      return existing;
    }

    return ((data ?? []) as DbCategory[]).map((row) => ({
      id: row.id,
      name: row.name,
      isDefault: false,
    }));
  },

  async createCategory(userId: string, name: string): Promise<CategoryRecord> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Category name cannot be empty.");

    const { data, error } = await supabase
      .from("categories")
      .insert({ user_id: userId, name: trimmed })
      .select("*")
      .single();

    if (error) {
      throw new Error(`Failed to create category: ${error.message}`);
    }

    const row = data as DbCategory;
    return {
      id: row.id,
      name: row.name,
      isDefault: false,
    };
  },

  async deleteCategory(categoryId: string): Promise<void> {
    const { error } = await supabase
      .from("categories")
      .delete()
      .eq("id", categoryId);

    if (error) {
      throw new Error(`Failed to delete category: ${error.message}`);
    }
  },
};
