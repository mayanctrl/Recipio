import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/common/Button";
import { Modal } from "@/components/common/Modal";
import { useApp } from "@/context/AppContext";
import { formatFileSize, getFileExtensionType, readFileAsDataUrl } from "@/services/ocrService";
import type { PurchaseCategory } from "@/types/recipio";
import { addMonthsToDate, DEMO_REFERENCE_DATE } from "@/utils/format";

const purchaseSchema = z.object({
  productName: z.string().min(2, "Product name must be at least 2 characters"),
  vendor: z.string().min(2, "Vendor name is required"),
  invoiceNumber: z.string().min(2, "Invoice number is required"),
  purchaseDate: z.string().min(4, "Purchase date is required"),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  category: z.enum(["Electronics", "Appliances", "Furniture", "Accessories", "Software", "Others"]),
  warrantyDurationMonths: z.coerce.number().min(0, "Cannot be negative"),
  warrantyProvider: z.string().optional(),
  warrantyStartDate: z.string().optional(),
  warrantyExpiryDate: z.string().optional(),
  returnDeadline: z.string().optional(),
  notes: z.string().optional(),
});

type PurchaseFormValues = z.infer<typeof purchaseSchema>;

const CATEGORIES: PurchaseCategory[] = [
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
];

function makeDefaultValues(): PurchaseFormValues {
  return {
    productName: "",
    vendor: "",
    invoiceNumber: `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`,
    purchaseDate: DEMO_REFERENCE_DATE,
    amount: 0,
    category: "Electronics",
    warrantyDurationMonths: 12,
    warrantyProvider: "",
    warrantyStartDate: DEMO_REFERENCE_DATE,
    warrantyExpiryDate: addMonthsToDate(DEMO_REFERENCE_DATE, 12),
    returnDeadline: "2026-12-21",
    notes: "",
  };
}

interface AddPurchaseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddPurchaseModal({ open, onOpenChange }: AddPurchaseModalProps) {
  const { addPurchase } = useApp();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    type: "pdf" | "jpg" | "png";
    size: string;
    previewDataUrl?: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PurchaseFormValues>({
    resolver: zodResolver(purchaseSchema),
    defaultValues: makeDefaultValues(),
  });

  useEffect(() => {
    if (open) {
      reset(makeDefaultValues());
      setAttachedFile(null);
    }
  }, [open, reset]);

  const warrantyMonths = watch("warrantyDurationMonths");
  const warrantyStart = watch("warrantyStartDate");

  useEffect(() => {
    if (warrantyStart && warrantyMonths > 0) {
      setValue("warrantyExpiryDate", addMonthsToDate(warrantyStart, Number(warrantyMonths)));
    } else if (Number(warrantyMonths) === 0) {
      setValue("warrantyExpiryDate", "");
    }
  }, [warrantyMonths, warrantyStart, setValue]);

  const handleAttachFile = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    const type = getFileExtensionType(file.name);
    const previewDataUrl = type !== "pdf" ? await readFileAsDataUrl(file) : undefined;
    setAttachedFile({
      name: file.name,
      type,
      size: formatFileSize(file.size),
      previewDataUrl,
    });
  };

  const onSubmit = (values: PurchaseFormValues) => {
    addPurchase({
      productName: values.productName,
      vendor: values.vendor,
      invoiceNumber: values.invoiceNumber,
      purchaseDate: values.purchaseDate,
      amount: values.amount,
      category: values.category,
      warrantyDurationMonths: values.warrantyDurationMonths,
      warrantyProvider: values.warrantyProvider?.trim() || undefined,
      warrantyStartDate: values.warrantyDurationMonths > 0 ? values.warrantyStartDate || values.purchaseDate : "",
      warrantyExpiryDate: values.warrantyDurationMonths > 0 ? values.warrantyExpiryDate || "" : "",
      returnDeadline: values.returnDeadline || "",
      receiptFileName:
        attachedFile?.name ?? `${values.vendor.replace(/\s+/g, "_")}_${values.invoiceNumber}.pdf`,
      receiptFileType: attachedFile?.type ?? "pdf",
      receiptFileSize: attachedFile?.size ?? "480 KB",
      receiptPreviewDataUrl: attachedFile?.previewDataUrl,
      ocrExtracted: false,
      notes: values.notes?.trim() || undefined,
    });
    toast.success("Purchase saved", {
      description: `${values.productName} added to your Receipt Vault.`,
    });
    reset(makeDefaultValues());
    setAttachedFile(null);
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add Purchase Manually"
      description="Record a receipt and configure its warranty and return tracking."
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Product Name
            </label>
            <input
              {...register("productName")}
              placeholder="e.g. MacBook Air M3 (13-inch)"
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
            {errors.productName && (
              <p className="mt-1 text-[12px] text-red-600">{errors.productName.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Vendor
            </label>
            <input
              {...register("vendor")}
              placeholder="e.g. Apple Store India"
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
            {errors.vendor && (
              <p className="mt-1 text-[12px] text-red-600">{errors.vendor.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Invoice Number
            </label>
            <input
              {...register("invoiceNumber")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
            {errors.invoiceNumber && (
              <p className="mt-1 text-[12px] text-red-600">{errors.invoiceNumber.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Purchase Date
            </label>
            <input
              type="date"
              {...register("purchaseDate")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Purchase Amount (₹)
            </label>
            <input
              type="number"
              min={1}
              {...register("amount")}
              placeholder="26990"
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] tabular-nums text-[var(--text-primary)]"
            />
            {errors.amount && (
              <p className="mt-1 text-[12px] text-red-600">{errors.amount.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Category
            </label>
            <select
              {...register("category")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 py-2 text-[14px] text-[var(--text-primary)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Warranty Duration (Months)
            </label>
            <input
              type="number"
              min={0}
              {...register("warrantyDurationMonths")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] tabular-nums text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Warranty Start Date
            </label>
            <input
              type="date"
              {...register("warrantyStartDate")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Warranty Expiry Date
            </label>
            <input
              type="date"
              {...register("warrantyExpiryDate")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Return Deadline
            </label>
            <input
              type="date"
              {...register("returnDeadline")}
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Warranty Provider
            </label>
            <input
              type="text"
              {...register("warrantyProvider")}
              placeholder="e.g. AppleCare Standard"
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Notes
            </label>
            <textarea
              rows={2}
              {...register("notes")}
              placeholder="Serial number, color variant, or store policy notes..."
              className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
              Attach Receipt File (Optional)
            </label>
            <input
              ref={fileRef}
              type="file"
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              className="hidden"
              onChange={(e) => void handleAttachFile(e.target.files)}
            />
            {attachedFile ? (
              <div className="flex items-center justify-between rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2">
                <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {attachedFile.name} ({attachedFile.size})
                </span>
                <button
                  type="button"
                  aria-label="Remove attached file"
                  onClick={() => setAttachedFile(null)}
                  className="text-[var(--text-muted)] hover:text-red-600"
                >
                  <X size={15} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-[8px] border border-dashed border-[var(--border-input)] bg-[var(--bg-dropzone)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:border-[#00b571] hover:text-[var(--text-primary)]"
              >
                <Paperclip size={15} />
                Attach JPG, PNG, or PDF receipt
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--border-divider)] pt-4">
          <Button variant="secondary" size="md" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={isSubmitting}>
            Save Purchase
          </Button>
        </div>
      </form>
    </Modal>
  );
}
