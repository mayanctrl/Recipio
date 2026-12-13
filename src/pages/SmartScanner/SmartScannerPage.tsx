import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  CheckCircle2,
  CloudUpload,
  FileEdit,
  FileText,
  Loader2,
  Minus,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import {
  DEFAULT_OCR_RESULT,
  SAMPLE_RECEIPTS,
  simulateOcrExtraction,
} from "@/services/ocrService";
import type { OCRResult, PurchaseCategory } from "@/types/recipio";
import { addMonthsToDate, DEMO_REFERENCE_DATE, formatCurrency } from "@/utils/format";

const scannerSchema = z.object({
  productName: z.string().min(2, "Product name is required"),
  vendor: z.string().min(2, "Vendor is required"),
  invoiceNumber: z.string().min(2, "Invoice number is required"),
  purchaseDate: z.string().min(4, "Purchase date is required"),
  amount: z.string().min(1, "Purchase amount is required"),
  category: z.enum(["Electronics", "Appliances", "Furniture", "Accessories", "Software", "Others"]),
  warrantyDuration: z.string().min(1, "Warranty duration is required"),
  warrantyProvider: z.string().optional(),
  warrantyStartDate: z.string().optional(),
  warrantyExpiryDate: z.string().optional(),
  returnDeadline: z.string().optional(),
  notes: z.string().optional(),
});

type ScannerFormValues = z.infer<typeof scannerSchema>;

const CATEGORIES: PurchaseCategory[] = [
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
];

function parseAmount(raw: string): number {
  const numeric = Number(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
}

function parseMonths(raw: string): number {
  const num = Number(raw.replace(/[^0-9]/g, ""));
  return Number.isFinite(num) ? num : 0;
}

function ocrResultToFormValues(result: OCRResult): ScannerFormValues {
  return {
    productName: result.fields.productName,
    vendor: result.fields.vendor,
    invoiceNumber: result.fields.invoiceNumber,
    purchaseDate: result.fields.purchaseDate,
    amount: formatCurrency(Number(result.fields.amount), "INR"),
    category: result.fields.category,
    warrantyDuration: `${result.fields.warrantyDurationMonths} Months`,
    warrantyProvider: result.fields.warrantyProvider ?? "",
    warrantyStartDate: result.fields.warrantyStartDate,
    warrantyExpiryDate: result.fields.warrantyExpiryDate,
    returnDeadline: result.fields.returnDeadline,
    notes: result.fields.notes ?? "",
  };
}

export function SmartScannerPage() {
  const { addPurchase } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialManual = searchParams.get("mode") === "manual";
  const [dragActive, setDragActive] = useState(false);
  const [ocrState, setOcrState] = useState<"review" | "processing" | "manual">(
    initialManual ? "manual" : "review"
  );
  const [progress, setProgress] = useState(100);
  const [queue, setQueue] = useState<OCRResult[]>([DEFAULT_OCR_RESULT]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sampleIndex, setSampleIndex] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);

  const ocrResult = queue[activeIndex] ?? DEFAULT_OCR_RESULT;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ScannerFormValues>({
    resolver: zodResolver(scannerSchema),
    defaultValues: initialManual
      ? {
          productName: "",
          vendor: "",
          invoiceNumber: `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`,
          purchaseDate: DEMO_REFERENCE_DATE,
          amount: "",
          category: "Electronics",
          warrantyDuration: "12 Months",
          warrantyProvider: "",
          warrantyStartDate: DEMO_REFERENCE_DATE,
          warrantyExpiryDate: addMonthsToDate(DEMO_REFERENCE_DATE, 12),
          returnDeadline: "2026-12-21",
          notes: "",
        }
      : ocrResultToFormValues(DEFAULT_OCR_RESULT),
  });

  const liveValues = watch();
  const watchedWarrantyDuration = watch("warrantyDuration");
  const watchedWarrantyStart = watch("warrantyStartDate");

  useEffect(() => {
    if (searchParams.get("mode") === "manual") {
      setOcrState("manual");
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const months = parseMonths(watchedWarrantyDuration || "0");
    if (months > 0 && watchedWarrantyStart) {
      setValue("warrantyExpiryDate", addMonthsToDate(watchedWarrantyStart, months));
    } else if (months === 0) {
      setValue("warrantyExpiryDate", "");
    }
  }, [watchedWarrantyDuration, watchedWarrantyStart, setValue]);

  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, [queue]);

  const selectQueueItem = (idx: number, items = queue) => {
    const target = items[idx];
    if (!target) return;
    setActiveIndex(idx);
    setPage(1);
    setOcrState("review");
    reset(ocrResultToFormValues(target));
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const validFiles: File[] = [];
    for (const file of Array.from(files)) {
      const ext = file.name.toLowerCase();
      const valid =
        ext.endsWith(".jpg") || ext.endsWith(".jpeg") || ext.endsWith(".png") || ext.endsWith(".pdf");
      if (!valid) {
        toast.error(`Unsupported format: ${file.name}`, {
          description: "Please upload JPG, JPEG, PNG, or PDF receipts.",
        });
        continue;
      }
      if (file.size > 25 * 1024 * 1024) {
        toast.error(`${file.name} exceeds 25 MB limit`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    setOcrState("processing");
    setProgress(8);
    setPage(1);

    const results: OCRResult[] = [];
    for (let i = 0; i < validFiles.length; i++) {
      const extracted = await simulateOcrExtraction(validFiles[i], (pct) => {
        const overall = Math.round(((i + pct / 100) / validFiles.length) * 100);
        setProgress(overall);
      });
      results.push(extracted);
    }

    setQueue(results);
    setActiveIndex(0);
    setOcrState("review");
    reset(ocrResultToFormValues(results[0]));

    toast.success("OCR extraction complete", {
      description:
        results.length === 1
          ? `Extracted fields from ${results[0].fileName} (simulated preview).`
          : `Processed ${results.length} receipts into review queue.`,
    });
  };

  const handleManualEntry = () => {
    setOcrState("manual");
    reset({
      productName: "",
      vendor: "",
      invoiceNumber: `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      purchaseDate: DEMO_REFERENCE_DATE,
      amount: "",
      category: "Electronics",
      warrantyDuration: "12 Months",
      warrantyProvider: "",
      warrantyStartDate: DEMO_REFERENCE_DATE,
      warrantyExpiryDate: addMonthsToDate(DEMO_REFERENCE_DATE, 12),
      returnDeadline: "2026-12-21",
      notes: "",
    });
    toast.info("Manual entry mode enabled");
  };

  const onSubmit = (values: ScannerFormValues) => {
    const parsedAmount = parseAmount(values.amount);
    if (parsedAmount <= 0) {
      toast.error("Enter a valid purchase amount");
      return;
    }
    const months = parseMonths(values.warrantyDuration);

    addPurchase({
      productName: values.productName,
      vendor: values.vendor,
      invoiceNumber: values.invoiceNumber,
      purchaseDate: values.purchaseDate,
      amount: parsedAmount,
      category: values.category,
      warrantyDurationMonths: months,
      warrantyProvider: values.warrantyProvider?.trim() || undefined,
      warrantyStartDate: months > 0 ? values.warrantyStartDate || values.purchaseDate : "",
      warrantyExpiryDate: months > 0 ? values.warrantyExpiryDate || "" : "",
      returnDeadline: values.returnDeadline || "",
      receiptFileName: ocrState === "manual" ? `${values.invoiceNumber}_manual.pdf` : ocrResult.fileName,
      receiptFileType: ocrState === "manual" ? "pdf" : ocrResult.fileType,
      receiptFileSize: ocrState === "manual" ? "320 KB" : ocrResult.fileSize,
      receiptPreviewDataUrl: ocrState === "manual" ? undefined : ocrResult.previewDataUrl,
      ocrExtracted: ocrState !== "manual",
      notes: values.notes?.trim() || undefined,
    });

    toast.success("Purchase saved to Receipt Vault", {
      description: `${values.productName} is now tracked.`,
    });

    if (ocrState !== "manual" && queue.length > 1) {
      const remaining = queue.filter((_, idx) => idx !== activeIndex);
      setQueue(remaining);
      selectQueueItem(0, remaining);
      return;
    }

    navigate("/vault");
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
            Smart Scanner
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Upload any receipt and let Recipio organize the details.
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={handleManualEntry}>
          <FileEdit size={16} />
          Manual Entry
        </Button>
      </section>

      {/* Top Row: Dropzone + OCR Status */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-3 rounded-[12px] border-2 border-dashed p-6 text-center transition-colors",
            dragActive
              ? "border-[#00b571] bg-[#e8fcf2] dark:bg-[#0f2c1f]"
              : "border-[#c0c0c0] bg-[var(--bg-dropzone)] dark:border-[var(--border-input)]"
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <CloudUpload size={24} />
          </span>

          <div className="space-y-1">
            <p className="text-[16px] font-medium text-[var(--text-primary)]">
              Drag &amp; drop receipts or invoices here
            </p>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Supports JPG, JPEG, PNG, and PDF • Multiple files up to 25 MB each
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />

          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()}>
              Browse Files
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const tpl = SAMPLE_RECEIPTS[sampleIndex % SAMPLE_RECEIPTS.length];
                setSampleIndex((n) => n + 1);
                const sample = new File(["mock-invoice"], tpl.fileName, {
                  type: "application/pdf",
                });
                const dt = new DataTransfer();
                dt.items.add(sample);
                void handleFiles(dt.files);
              }}
            >
              Try Sample Receipt
            </Button>
          </div>
        </div>

        {/* OCR Extraction Status */}
        <Card className="flex flex-col justify-between p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-medium text-[var(--text-primary)]">
              OCR Extraction Status
            </h2>
            {ocrState === "processing" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0b1215] px-2.5 py-1 text-[12px] font-medium text-white">
                <Loader2 size={13} className="animate-spin text-[#00b571]" />
                Scanning...
              </span>
            ) : ocrState === "manual" ? (
              <StatusBadge status="none" label="Manual Mode" />
            ) : (
              <StatusBadge status="review" label="Review Required" />
            )}
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between gap-3 text-[12px] font-medium text-[#046307] dark:text-[#34d399]">
              <span className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={16} className="shrink-0" />
                <span className="truncate">
                  {ocrState === "manual"
                    ? "Manual purchase form active"
                    : `Uploaded: ${ocrResult.fileName}`}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                {ocrState === "manual" ? "—" : ocrResult.fileSize}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 text-[12px] font-medium text-[#046307] dark:text-[#34d399]">
              <span className="flex items-center gap-2 min-w-0">
                {ocrState === "processing" ? (
                  <Loader2 size={16} className="shrink-0 animate-spin" />
                ) : (
                  <CheckCircle2 size={16} className="shrink-0" />
                )}
                <span className="truncate">
                  {ocrState === "manual"
                    ? "Ready for direct manual input"
                    : "Processing document & extracting fields (simulated)"}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{ocrState === "manual" ? "—" : `${progress}%`}</span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#d1fae5] dark:bg-[#1a472a]">
              <div
                className="h-full rounded-full bg-[#00b571] transition-all duration-200"
                style={{ width: `${ocrState === "manual" ? 100 : progress}%` }}
              />
            </div>

            <p className="pt-1 text-[13px] text-[var(--text-secondary)]">
              {ocrState === "processing"
                ? "Running client-side OCR preview simulation..."
                : ocrState === "manual"
                ? "Fill out the fields below and click Save Purchase to store in Receipt Vault."
                : "10 fields extracted. Please review and confirm before saving."}
            </p>
          </div>
        </Card>
      </section>

      {/* Multi-file Queue Bar */}
      {ocrState !== "manual" && queue.length > 1 && (
        <Card className="flex flex-wrap items-center gap-2 p-3">
          <span className="px-2 text-[12px] font-medium text-[var(--text-secondary)]">
            Queue ({queue.length} receipts):
          </span>
          {queue.map((item, idx) => (
            <div
              key={`${item.fileName}-${idx}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                idx === activeIndex
                  ? "border-[#00b571] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]"
                  : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <button
                type="button"
                onClick={() => selectQueueItem(idx)}
                className="inline-flex items-center gap-1.5"
              >
                <FileText size={13} />
                <span className="max-w-[160px] truncate">{item.fileName}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${item.fileName} from queue`}
                onClick={() => {
                  const next = queue.filter((_, i) => i !== idx);
                  setQueue(next);
                  const nextIdx = Math.min(activeIndex, next.length - 1);
                  selectQueueItem(nextIdx, next);
                }}
                className="ml-0.5 opacity-70 hover:opacity-100"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </Card>
      )}

      {/* Bottom Row: Document Preview + Extracted Form */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Document Preview */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[var(--border-divider)] pb-3">
            <h2 className="text-[16px] font-medium text-[var(--text-primary)]">Document Preview</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(70, z - 15))}
                className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Minus size={14} />
              </button>
              <span className="w-11 text-center text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
                {zoom}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(145, z + 15))}
                className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          <div className="my-4 flex min-h-[420px] items-center justify-center overflow-auto rounded-[8px] border border-[var(--border-header)] bg-[var(--bg-dropzone)] p-4">
            {ocrState !== "manual" && ocrResult.previewUrl ? (
              <img
                src={ocrResult.previewUrl}
                alt={`Preview of ${ocrResult.fileName}`}
                style={{ transform: `scale(${zoom / 100})` }}
                className="max-h-[380px] rounded-[6px] object-contain shadow-sm transition-transform duration-150"
              />
            ) : (
              <div
                style={{ transform: `scale(${zoom / 100})` }}
                className="w-full max-w-[300px] origin-center rounded-[8px] border border-[var(--border-default)] bg-white p-5 text-[#0b1215] shadow-sm transition-transform duration-150"
              >
                <div className="flex items-start justify-between border-b border-[#e6e6e6] pb-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1a472a]">
                      {ocrState === "manual" ? "Manual Draft Ledger" : "Tax Invoice"}
                    </p>
                    <p className="mt-0.5 text-[14px] font-semibold">
                      {liveValues.vendor || "Vendor Name"}
                    </p>
                  </div>
                  <span className="rounded bg-[#d1fae5] px-1.5 py-0.5 text-[10px] font-medium text-[#1a472a]">
                    PAGE {page}
                  </span>
                </div>

                {page === 1 ? (
                  <div className="mt-3 space-y-2.5 text-[11px]">
                    <div className="flex justify-between text-[#36454f]">
                      <span>Invoice #</span>
                      <span className="font-medium tabular-nums text-[#0b1215]">
                        {liveValues.invoiceNumber || "—"}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#36454f]">
                      <span>Date</span>
                      <span className="font-medium tabular-nums text-[#0b1215]">
                        {liveValues.purchaseDate || "—"}
                      </span>
                    </div>
                    <div className="border-t border-dashed border-[#d9d9d9] pt-2.5">
                      <p className="font-medium text-[#0b1215]">
                        {liveValues.productName || "Product Name"}
                      </p>
                      <p className="mt-0.5 text-[#36454f]">
                        Category: {liveValues.category || "Electronics"}
                      </p>
                    </div>
                    <div className="flex justify-between border-t border-[#e6e6e6] pt-2.5 text-[12px] font-semibold">
                      <span>Total Paid</span>
                      <span className="tabular-nums text-[#1a472a]">
                        {liveValues.amount || "—"}
                      </span>
                    </div>
                    <div className="rounded bg-[#f6fefa] p-2 text-[10px] text-[#36454f]">
                      Warranty: {liveValues.warrantyDuration || "None"} • Return until{" "}
                      {liveValues.returnDeadline || "N/A"}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2 text-[11px] text-[#36454f]">
                    <p className="font-medium text-[#0b1215]">Warranty &amp; Return Terms</p>
                    <p>
                      1. Manufacturer coverage active from {liveValues.warrantyStartDate || "purchase date"}{" "}
                      through {liveValues.warrantyExpiryDate || "expiry"}.
                    </p>
                    {liveValues.warrantyProvider && (
                      <p>2. Provider: {liveValues.warrantyProvider}.</p>
                    )}
                    <p>
                      {liveValues.warrantyProvider ? "3." : "2."} Keep digital invoice for authorized
                      service claims.
                    </p>
                    <p>
                      {liveValues.warrantyProvider ? "4." : "3."} Return window valid until{" "}
                      {liveValues.returnDeadline || "N/A"}.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Page {page} of {ocrResult.pageCount}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= ocrResult.pageCount}
                onClick={() => setPage((p) => Math.min(ocrResult.pageCount, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>

        {/* Extracted Details Form */}
        <Card className="p-6 lg:col-span-7">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div className="flex items-center gap-3 rounded-[8px] border border-[var(--border-ai-banner)] bg-[var(--bg-ai-banner)] px-4 py-3 text-[#1a472a] dark:text-[#d1fae5]">
              <Sparkles size={18} className="shrink-0 text-[#00b571]" />
              <p className="text-[13.5px]">
                {ocrState === "manual"
                  ? "Manual Entry mode: fill in your purchase and warranty details below."
                  : "Simulated OCR extracted these fields from your invoice. Please review before saving."}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Product Name</label>
                  {ocrState !== "manual" && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      AI • {ocrResult.confidence.productName}%
                    </span>
                  )}
                </div>
                <input
                  {...register("productName")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.productName && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.productName.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Vendor</label>
                  {ocrState !== "manual" && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      AI • {ocrResult.confidence.vendor}%
                    </span>
                  )}
                </div>
                <input
                  {...register("vendor")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.vendor && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.vendor.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Invoice Number</label>
                  {ocrState !== "manual" && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      AI • {ocrResult.confidence.invoiceNumber}%
                    </span>
                  )}
                </div>
                <input
                  {...register("invoiceNumber")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.invoiceNumber && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.invoiceNumber.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Purchase Date</label>
                  {ocrState !== "manual" && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      AI • {ocrResult.confidence.purchaseDate}%
                    </span>
                  )}
                </div>
                <input
                  type="date"
                  {...register("purchaseDate")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Purchase Amount (₹)</label>
                  {ocrState !== "manual" && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      AI • {ocrResult.confidence.amount}%
                    </span>
                  )}
                </div>
                <input
                  {...register("amount")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] tabular-nums text-[var(--text-primary)]"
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
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--text-primary)]"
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
                  Warranty Duration
                </label>
                <input
                  {...register("warrantyDuration")}
                  placeholder="e.g. 12 Months"
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                  Warranty Start Date
                </label>
                <input
                  type="date"
                  {...register("warrantyStartDate")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                  Warranty Expiry Date
                </label>
                <input
                  type="date"
                  {...register("warrantyExpiryDate")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                  Return Deadline
                </label>
                <input
                  type="date"
                  {...register("returnDeadline")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                  Warranty Provider
                </label>
                <input
                  {...register("warrantyProvider")}
                  placeholder="e.g. AppleCare Standard"
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]">
                  Notes
                </label>
                <textarea
                  rows={2}
                  {...register("notes")}
                  placeholder="Serial number, variant, or claim notes..."
                  className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[var(--border-divider)] pt-4">
              <Button variant="ghost" size="md" onClick={() => navigate("/vault")}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md">
                {ocrState !== "manual" && queue.length > 1
                  ? `Save & Next (${queue.length - 1} left)`
                  : "Save Purchase"}
              </Button>
            </div>
          </form>
        </Card>
      </section>
    </div>
  );
}
