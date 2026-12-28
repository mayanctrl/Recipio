import { supabase } from "@/lib/supabaseClient";
import type { DbReturnPolicy } from "@/types/supabase";
import { calculateReturnDeadline } from "@/warranty/warrantyEngine";

export interface UpsertReturnPolicyInput {
  id?: string;
  receiptId: string;
  receiptItemId?: string | null;
  purchaseDate: string;
  returnPeriodDays?: number | null;
  explicitDeadline?: string | null;
  status?: string;
  returnConditions?: string | null;
}

export const returnService = {
  async listReturnPolicies(userId: string): Promise<DbReturnPolicy[]> {
    const { data, error } = await supabase
      .from("return_policies")
      .select("*")
      .eq("user_id", userId)
      .order("return_deadline", { ascending: true });

    if (error) throw new Error(`Failed to fetch return policies: ${error.message}`);
    return (data ?? []) as DbReturnPolicy[];
  },

  async upsertReturnPolicy(
    userId: string,
    input: UpsertReturnPolicyInput
  ): Promise<DbReturnPolicy> {
    const deadline =
      input.explicitDeadline ||
      calculateReturnDeadline(input.purchaseDate, input.returnPeriodDays) ||
      null;

    const payload = {
      user_id: userId,
      receipt_id: input.receiptId,
      receipt_item_id: input.receiptItemId ?? null,
      return_period_days: input.returnPeriodDays ?? null,
      purchase_date: input.purchaseDate,
      return_deadline: deadline,
      status: input.status ?? "open",
      return_conditions: input.returnConditions?.trim() || null,
    };

    if (input.id) {
      const { data, error } = await supabase
        .from("return_policies")
        .update(payload)
        .eq("id", input.id)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (error) throw new Error(`Failed to update return policy: ${error.message}`);
      return data as DbReturnPolicy;
    }

    const { data, error } = await supabase
      .from("return_policies")
      .insert(payload)
      .select("*")
      .single();
    if (error) throw new Error(`Failed to create return policy: ${error.message}`);
    return data as DbReturnPolicy;
  },

  async deleteReturnPolicy(userId: string, policyId: string): Promise<void> {
    const { error } = await supabase
      .from("return_policies")
      .delete()
      .eq("id", policyId)
      .eq("user_id", userId);
    if (error) throw new Error(`Failed to delete return policy: ${error.message}`);
  },
};
