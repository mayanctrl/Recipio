import { supabase } from "@/lib/supabaseClient";
import type { DbWarranty } from "@/types/supabase";
import { calculateWarrantyExpiry } from "@/warranty/warrantyEngine";

export interface UpsertWarrantyInput {
  id?: string;
  receiptId: string;
  receiptItemId?: string | null;
  warrantyName: string;
  warrantyProvider?: string | null;
  startDate?: string | null;
  durationMonths: number;
  explicitEndDate?: string | null;
  status?: string;
  terms?: string | null;
}

export const warrantyService = {
  async listWarranties(userId: string): Promise<DbWarranty[]> {
    const { data, error } = await supabase
      .from("warranties")
      .select("*")
      .eq("user_id", userId)
      .order("end_date", { ascending: true });

    if (error) throw new Error(`Failed to fetch warranties: ${error.message}`);
    return (data ?? []) as DbWarranty[];
  },

  async upsertWarranty(userId: string, input: UpsertWarrantyInput): Promise<DbWarranty> {
    const endDate =
      input.explicitEndDate ||
      calculateWarrantyExpiry({
        startDate: input.startDate,
        durationMonths: input.durationMonths,
      }) ||
      null;

    const payload = {
      user_id: userId,
      receipt_id: input.receiptId,
      receipt_item_id: input.receiptItemId ?? null,
      warranty_name: input.warrantyName.trim(),
      warranty_provider: input.warrantyProvider?.trim() || null,
      start_date: input.startDate || null,
      end_date: endDate,
      duration_months: Math.max(0, Math.trunc(input.durationMonths)),
      status: input.status ?? "active",
      terms: input.terms?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    if (input.id) {
      const { data, error } = await supabase
        .from("warranties")
        .update(payload)
        .eq("id", input.id)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (error) throw new Error(`Failed to update warranty: ${error.message}`);
      return data as DbWarranty;
    }

    const { data, error } = await supabase
      .from("warranties")
      .insert(payload)
      .select("*")
      .single();
    if (error) throw new Error(`Failed to create warranty: ${error.message}`);
    return data as DbWarranty;
  },

  async deleteWarranty(userId: string, warrantyId: string): Promise<void> {
    const { error } = await supabase
      .from("warranties")
      .delete()
      .eq("id", warrantyId)
      .eq("user_id", userId);
    if (error) throw new Error(`Failed to delete warranty: ${error.message}`);
  },
};
