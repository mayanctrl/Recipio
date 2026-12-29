import { supabase } from "@/lib/supabaseClient";
import type {
  CategoryRecord,
  CurrencyCode,
  ExtractedLineItem,
  Purchase,
  PurchaseCategory,
  ReceiptFileType,
} from "@/types/recipio";
import type {
  DbReceipt,
  DbReceiptItem,
  DbReturnPolicy,
  DbWarranty,
} from "@/types/supabase";
import { storageBucketService } from "./storageBucketService";

const KNOWN_UI_CATEGORIES = new Set<PurchaseCategory>([
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
]);

function normalizeUiCategory(name: string | undefined | null): PurchaseCategory {
  if (name && KNOWN_UI_CATEGORIES.has(name as PurchaseCategory)) {
    return name as PurchaseCategory;
  }
  return "Others";
}

function normalizeFileType(raw: string | null | undefined, filePath: string | null | undefined): ReceiptFileType {
  const candidate = (raw || "").toLowerCase();
  if (candidate === "pdf" || candidate === "jpg" || candidate === "jpeg" || candidate === "png" || candidate === "webp") {
    return candidate;
  }
  const pathLower = (filePath || "").toLowerCase();
  if (pathLower.endsWith(".pdf")) return "pdf";
  if (pathLower.endsWith(".png")) return "png";
  if (pathLower.endsWith(".webp")) return "webp";
  return "jpg";
}

function normalizeCurrency(raw: string | null | undefined): CurrencyCode {
  if (raw === "USD" || raw === "EUR" || raw === "GBP" || raw === "INR") return raw;
  return "INR";
}

export interface CreateReceiptBundleInput {
  purchase: Omit<Purchase, "id" | "createdAt">;
  categories: CategoryRecord[];
  sourceFile?: File;
}

export const receiptService = {
  /**
   * Fetches all receipts for the current user alongside their linked `receipt_items`,
   * `warranties`, and `return_policies`, hydrating `Purchase[]` for the existing UI.
   */
  async listPurchases(userId: string, categories: CategoryRecord[]): Promise<Purchase[]> {
    const [receiptsRes, itemsRes, warrantiesRes, returnsRes] = await Promise.all([
      supabase
        .from("receipts")
        .select("*")
        .eq("user_id", userId)
        .order("purchase_date", { ascending: false }),
      supabase.from("receipt_items").select("*").eq("user_id", userId),
      supabase.from("warranties").select("*").eq("user_id", userId),
      supabase.from("return_policies").select("*").eq("user_id", userId),
    ]);

    if (receiptsRes.error) throw new Error(`Failed to fetch receipts: ${receiptsRes.error.message}`);
    if (itemsRes.error) throw new Error(`Failed to fetch receipt items: ${itemsRes.error.message}`);
    if (warrantiesRes.error) throw new Error(`Failed to fetch warranties: ${warrantiesRes.error.message}`);
    if (returnsRes.error) throw new Error(`Failed to fetch return policies: ${returnsRes.error.message}`);

    const catById = new Map<string, CategoryRecord>(categories.map((c) => [c.id, c]));
    const itemsByReceipt = new Map<string, DbReceiptItem[]>();
    for (const item of (itemsRes.data ?? []) as DbReceiptItem[]) {
      const list = itemsByReceipt.get(item.receipt_id) ?? [];
      list.push(item);
      itemsByReceipt.set(item.receipt_id, list);
    }

    const warrantyByReceipt = new Map<string, DbWarranty>();
    for (const w of (warrantiesRes.data ?? []) as DbWarranty[]) {
      if (!warrantyByReceipt.has(w.receipt_id)) {
        warrantyByReceipt.set(w.receipt_id, w);
      }
    }

    const returnByReceipt = new Map<string, DbReturnPolicy>();
    for (const r of (returnsRes.data ?? []) as DbReturnPolicy[]) {
      if (!returnByReceipt.has(r.receipt_id)) {
        returnByReceipt.set(r.receipt_id, r);
      }
    }

    return ((receiptsRes.data ?? []) as DbReceipt[]).map((rec) => {
      const items = itemsByReceipt.get(rec.id) ?? [];
      const primaryItem = items[0];
      const warranty = warrantyByReceipt.get(rec.id);
      const ret = returnByReceipt.get(rec.id);

      const categoryRecord = primaryItem?.category_id
        ? catById.get(primaryItem.category_id)
        : undefined;

      const lineItems: ExtractedLineItem[] = items.map((it) => ({
        name: it.product_name,
        quantity: it.quantity,
        unitPrice: it.unit_price,
        totalPrice: it.total_price,
      }));

      const fileNameFromPath = rec.receipt_image_path
        ? rec.receipt_image_path.split("/").pop() || "receipt"
        : `${rec.merchant_name.replace(/\s+/g, "_")}_${rec.purchase_date}.${normalizeFileType(rec.file_type, null)}`;

      return {
        id: rec.id,
        productName: primaryItem?.product_name || rec.merchant_name,
        vendor: rec.merchant_name,
        invoiceNumber: rec.invoice_number ?? "",
        purchaseDate: rec.purchase_date,
        amount: Number(rec.total_amount) || 0,
        currency: normalizeCurrency(rec.currency),
        originalAmount: Number(rec.total_amount) || 0,
        category: normalizeUiCategory(categoryRecord?.name),
        categoryId: primaryItem?.category_id ?? null,
        warrantyId: warranty?.id,
        warrantyDurationMonths: warranty?.duration_months ?? 0,
        warrantyStartDate: warranty?.start_date ?? "",
        warrantyExpiryDate: warranty?.end_date ?? "",
        warrantyProvider: warranty?.warranty_provider ?? undefined,
        returnPolicyId: ret?.id,
        returnPeriodDays: ret?.return_period_days ?? null,
        returnDeadline: ret?.return_deadline ?? "",
        receiptFileName: fileNameFromPath,
        receiptFileType: normalizeFileType(rec.file_type, rec.receipt_image_path),
        receiptFileSize: "Stored in Cloud",
        receiptImagePath: rec.receipt_image_path ?? undefined,
        hasStoredFile: Boolean(rec.receipt_image_path),
        paymentMethod: rec.payment_method ?? undefined,
        subtotal: rec.subtotal,
        taxAmount: rec.tax_amount,
        discountAmount: rec.discount_amount,
        ocrData: rec.ocr_data,
        rawOcrText: rec.ocr_raw_text ?? undefined,
        ocrExtracted: Boolean(rec.ocr_raw_text || rec.ocr_data),
        lineItems,
        notes: rec.notes ?? undefined,
        createdAt: rec.created_at,
        updatedAt: rec.updated_at,
      };
    });
  },

  /**
   * Creates a receipt, uploads its file (if provided) to the private `receipts` bucket,
   * inserts `receipt_items`, and optionally inserts `warranties` & `return_policies`.
   */
  async createPurchase(
    userId: string,
    { purchase, categories, sourceFile }: CreateReceiptBundleInput
  ): Promise<Purchase> {
    const receiptId = crypto.randomUUID();
    let uploadedPath: string | null = null;

    if (sourceFile) {
      uploadedPath = await storageBucketService.uploadReceiptFile(userId, receiptId, sourceFile);
    }

    const receiptPayload = {
      id: receiptId,
      user_id: userId,
      merchant_name: purchase.vendor.trim(),
      purchase_date: purchase.purchaseDate,
      total_amount: purchase.originalAmount ?? purchase.amount,
      currency: purchase.currency ?? "INR",
      invoice_number: purchase.invoiceNumber?.trim() || null,
      receipt_image_path: uploadedPath,
      file_type: purchase.receiptFileType,
      payment_method: purchase.paymentMethod?.trim() || null,
      subtotal: purchase.subtotal ?? null,
      tax_amount: purchase.taxAmount ?? null,
      discount_amount: purchase.discountAmount ?? null,
      ocr_raw_text: purchase.rawOcrText ?? null,
      ocr_data: purchase.ocrData ?? null,
      notes: purchase.notes ?? null,
      status: "verified",
    };

    const { data: receiptRow, error: recErr } = await supabase
      .from("receipts")
      .insert(receiptPayload)
      .select("*")
      .single();

    if (recErr) {
      // Clean up orphaned Storage file if DB insert fails
      if (uploadedPath) {
        await storageBucketService.deleteReceiptFile(uploadedPath).catch(() => undefined);
      }
      throw new Error(`Failed to save receipt: ${recErr.message}`);
    }

    const matchedCategory = categories.find(
      (c) => c.name.toLowerCase() === purchase.category.toLowerCase()
    );
    const categoryId = purchase.categoryId ?? matchedCategory?.id ?? null;

    const rollbackReceiptBundle = async () => {
      await supabase.from("return_policies").delete().eq("receipt_id", receiptId).eq("user_id", userId);
      await supabase.from("warranties").delete().eq("receipt_id", receiptId).eq("user_id", userId);
      await supabase.from("receipt_items").delete().eq("receipt_id", receiptId).eq("user_id", userId);
      await supabase.from("receipts").delete().eq("id", receiptId).eq("user_id", userId);
      if (uploadedPath) {
        await storageBucketService.deleteReceiptFile(uploadedPath).catch(() => undefined);
      }
    };

    const itemsToInsert =
      purchase.lineItems && purchase.lineItems.length > 0
        ? purchase.lineItems.map((li) => ({
            receipt_id: receiptId,
            user_id: userId,
            category_id: categoryId,
            product_name: li.name.trim() || purchase.productName.trim(),
            quantity: Math.max(1, Math.round(li.quantity ?? 1)),
            unit_price: li.unitPrice ?? null,
            total_price: li.totalPrice ?? null,
          }))
        : [
            {
              receipt_id: receiptId,
              user_id: userId,
              category_id: categoryId,
              product_name: purchase.productName.trim(),
              quantity: 1,
              unit_price: purchase.originalAmount ?? purchase.amount,
              total_price: purchase.originalAmount ?? purchase.amount,
            },
          ];

    const { data: insertedItems, error: itemsErr } = await supabase
      .from("receipt_items")
      .insert(itemsToInsert)
      .select("*");

    if (itemsErr) {
      await rollbackReceiptBundle();
      throw new Error(`Failed to save receipt items: ${itemsErr.message}`);
    }

    const primaryItemId = (insertedItems?.[0] as DbReceiptItem | undefined)?.id ?? null;

    let warrantyId: string | undefined;
    const normalizedDurationMonths = Math.max(0, Math.round(purchase.warrantyDurationMonths || 0));
    if (normalizedDurationMonths > 0 || purchase.warrantyExpiryDate) {
      const { data: wRow, error: wErr } = await supabase
        .from("warranties")
        .insert({
          user_id: userId,
          receipt_id: receiptId,
          receipt_item_id: primaryItemId,
          warranty_name: purchase.productName.trim(),
          warranty_provider: purchase.warrantyProvider ?? null,
          start_date: purchase.warrantyStartDate || null,
          end_date: purchase.warrantyExpiryDate || null,
          duration_months: normalizedDurationMonths,
          status: "active",
        })
        .select("id")
        .single();

      if (wErr) {
        await rollbackReceiptBundle();
        throw new Error(`Failed to save warranty: ${wErr.message}`);
      }
      warrantyId = wRow?.id;
    }

    let returnPolicyId: string | undefined;
    const normalizedReturnDays =
      purchase.returnPeriodDays !== null && purchase.returnPeriodDays !== undefined
        ? Math.max(0, Math.round(purchase.returnPeriodDays))
        : null;

    if (purchase.returnDeadline || (normalizedReturnDays !== null && normalizedReturnDays > 0)) {
      const { data: rRow, error: rErr } = await supabase
        .from("return_policies")
        .insert({
          user_id: userId,
          receipt_id: receiptId,
          receipt_item_id: primaryItemId,
          return_period_days: normalizedReturnDays,
          purchase_date: purchase.purchaseDate,
          return_deadline: purchase.returnDeadline || null,
          status: "open",
        })
        .select("id")
        .single();

      if (rErr) {
        await rollbackReceiptBundle();
        throw new Error(`Failed to save return policy: ${rErr.message}`);
      }
      returnPolicyId = rRow?.id;
    }

    const savedRec = receiptRow as DbReceipt;
    return {
      ...purchase,
      id: savedRec.id,
      categoryId,
      warrantyId,
      returnPolicyId,
      receiptImagePath: uploadedPath ?? undefined,
      hasStoredFile: Boolean(uploadedPath),
      createdAt: savedRec.created_at,
      updatedAt: savedRec.updated_at,
    };
  },

  async updatePurchase(
    userId: string,
    purchase: Purchase,
    patch: Partial<Purchase>,
    categories: CategoryRecord[]
  ): Promise<void> {
    const merged: Purchase = { ...purchase, ...patch };
    const nowIso = new Date().toISOString();

    const { error: recErr } = await supabase
      .from("receipts")
      .update({
        merchant_name: merged.vendor.trim(),
        purchase_date: merged.purchaseDate,
        total_amount: merged.originalAmount ?? merged.amount,
        currency: merged.currency ?? "INR",
        invoice_number: merged.invoiceNumber?.trim() || null,
        payment_method: merged.paymentMethod?.trim() || null,
        notes: merged.notes?.trim() || null,
        updated_at: nowIso,
      })
      .eq("id", purchase.id)
      .eq("user_id", userId);

    if (recErr) throw new Error(`Failed to update receipt: ${recErr.message}`);

    const matchedCategory = categories.find(
      (c) => c.name.toLowerCase() === merged.category.toLowerCase()
    );
    const categoryId = patch.categoryId ?? matchedCategory?.id ?? merged.categoryId ?? null;

    // Update primary item name & category
    const { data: existingItems } = await supabase
      .from("receipt_items")
      .select("id")
      .eq("receipt_id", purchase.id)
      .eq("user_id", userId)
      .limit(1);

    if (existingItems && existingItems[0]) {
      const { error: itemErr } = await supabase
        .from("receipt_items")
        .update({
          product_name: merged.productName.trim(),
          category_id: categoryId,
        })
        .eq("id", existingItems[0].id);
      if (itemErr) throw new Error(`Failed to update receipt item: ${itemErr.message}`);
    }

    // Sync warranty table
    if (merged.warrantyDurationMonths > 0 || merged.warrantyExpiryDate) {
      if (merged.warrantyId) {
        const { error: wErr } = await supabase
          .from("warranties")
          .update({
            warranty_name: merged.productName.trim(),
            warranty_provider: merged.warrantyProvider ?? null,
            start_date: merged.warrantyStartDate || null,
            end_date: merged.warrantyExpiryDate || null,
            duration_months: merged.warrantyDurationMonths,
            updated_at: nowIso,
          })
          .eq("id", merged.warrantyId)
          .eq("user_id", userId);
        if (wErr) throw new Error(`Failed to update warranty: ${wErr.message}`);
      } else {
        const { error: wErr } = await supabase.from("warranties").insert({
          user_id: userId,
          receipt_id: purchase.id,
          warranty_name: merged.productName.trim(),
          warranty_provider: merged.warrantyProvider ?? null,
          start_date: merged.warrantyStartDate || null,
          end_date: merged.warrantyExpiryDate || null,
          duration_months: merged.warrantyDurationMonths,
          status: "active",
        });
        if (wErr) throw new Error(`Failed to create warranty: ${wErr.message}`);
      }
    } else if (merged.warrantyId) {
      await supabase.from("warranties").delete().eq("id", merged.warrantyId).eq("user_id", userId);
    }

    // Sync return_policies table
    if (merged.returnDeadline) {
      if (merged.returnPolicyId) {
        const { error: rErr } = await supabase
          .from("return_policies")
          .update({
            purchase_date: merged.purchaseDate,
            return_deadline: merged.returnDeadline,
            return_period_days: merged.returnPeriodDays ?? null,
          })
          .eq("id", merged.returnPolicyId)
          .eq("user_id", userId);
        if (rErr) throw new Error(`Failed to update return policy: ${rErr.message}`);
      } else {
        const { error: rErr } = await supabase.from("return_policies").insert({
          user_id: userId,
          receipt_id: purchase.id,
          purchase_date: merged.purchaseDate,
          return_deadline: merged.returnDeadline,
          return_period_days: merged.returnPeriodDays ?? null,
          status: "open",
        });
        if (rErr) throw new Error(`Failed to create return policy: ${rErr.message}`);
      }
    } else if (merged.returnPolicyId) {
      await supabase
        .from("return_policies")
        .delete()
        .eq("id", merged.returnPolicyId)
        .eq("user_id", userId);
    }
  },

  async deletePurchases(userId: string, targets: Purchase[]): Promise<void> {
    if (targets.length === 0) return;
    const ids = targets.map((t) => t.id);

    // Fetch linked reminder IDs first so notifications referencing them can be cleared cleanly
    const { data: linkedReminders } = await supabase
      .from("reminders")
      .select("id")
      .in("receipt_id", ids)
      .eq("user_id", userId);

    const reminderIds = (linkedReminders ?? []).map((r) => r.id as string);
    if (reminderIds.length > 0) {
      await supabase
        .from("notifications")
        .delete()
        .in("reminder_id", reminderIds)
        .eq("user_id", userId);
    }

    await supabase.from("reminders").delete().in("receipt_id", ids).eq("user_id", userId);
    await supabase.from("warranties").delete().in("receipt_id", ids).eq("user_id", userId);
    await supabase.from("return_policies").delete().in("receipt_id", ids).eq("user_id", userId);
    await supabase.from("receipt_items").delete().in("receipt_id", ids).eq("user_id", userId);

    const { error } = await supabase
      .from("receipts")
      .delete()
      .in("id", ids)
      .eq("user_id", userId);

    if (error) {
      throw new Error(`Failed to delete receipt(s): ${error.message}`);
    }

    // Remove private Storage objects
    for (const target of targets) {
      if (target.receiptImagePath) {
        await storageBucketService.deleteReceiptFile(target.receiptImagePath).catch(() => undefined);
      }
    }
  },
};
