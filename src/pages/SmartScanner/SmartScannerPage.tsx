import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  FileEdit,
  FileText,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ScanLine,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import { processReceiptDocument } from "@/services/ocrService";
import type {
  CurrencyCode,
  OCRResult,
  PreprocessMode,
  PurchaseCategory,
  ScanProgressEvent,
} from "@/types/recipio";
import { getTodayISODate } from "@/utils/dateUtils";
import { convertToBaseInr } from "@/utils/format";
import {
  MAX_RECEIPT_FILE_BYTES,
  parseUserAmount,
  parseWarrantyMonthsInput,
  validateReceiptFile,
} from "@/utils/validation";
import { calculateWarrantyExpiry } from "@/warranty/warrantyEngine";

const scannerSchema = z.object({
  productName: z.string().min(2, "Product name is required"),
  vendor: z.string().min(2, "Vendor / merchant name is required"),
  invoiceNumber: z.string().optional(),
  purchaseDate: z.string().min(4, "Purchase date is required"),
  amount: z.string().min(1, "Purchase amount is required"),
  currency: z.enum(["INR", "USD", "EUR", "GBP"]),
  category: z.enum(["Electronics", "Appliances", "Furniture", "Accessories", "Software", "Others"]),
  paymentMethod: z.string().optional(),
  warrantyDuration: z.string().optional(),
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

const CURRENCIES: CurrencyCode[] = ["INR", "USD", "EUR", "GBP"];

const PREPROCESS_MODES: Array<{ value: PreprocessMode; label: string }> = [
  { value: "auto", label: "Auto (Recommended)" },
  { value: "original", label: "Original Image" },
  { value: "enhanced", label: "Enhanced Contrast" },
  { value: "high_contrast", label: "High Contrast (B&W)" },
];

function emptyFormValues(includeToday = false): ScannerFormValues {
  return {
    productName: "",
    vendor: "",
    invoiceNumber: "",
    purchaseDate: includeToday ? getTodayISODate() : "",
    amount: "",
    currency: "INR",
    category: "Electronics",
    paymentMethod: "",
    warrantyDuration: "",
    warrantyProvider: "",
    warrantyStartDate: "",
    warrantyExpiryDate: "",
    returnDeadline: "",
    notes: "",
  };
}

function ocrResultToFormValues(result: OCRResult): ScannerFormValues {
  return {
    productName: result.fields.productName,
    vendor: result.fields.vendor,
    invoiceNumber: result.fields.invoiceNumber,
    purchaseDate: result.fields.purchaseDate,
    amount: result.fields.amount,
    currency: result.fields.currency,
    category: result.fields.category,
    paymentMethod: "",
    warrantyDuration:
      result.fields.warrantyDurationMonths > 0
        ? `${result.fields.warrantyDurationMonths} Months`
        : "",
    warrantyProvider: result.fields.warrantyProvider ?? "",
    warrantyStartDate: result.fields.warrantyStartDate,
    warrantyExpiryDate: result.fields.warrantyExpiryDate,
    returnDeadline: result.fields.returnDeadline,
    notes: result.fields.notes ?? "",
  };
}

/**
 * Generates a crisp PNG receipt image on a canvas so users can test the
 * REAL Tesseract.js + Regex extraction pipeline with zero hardcoded mock output.
 */
async function createSampleReceiptPngFile(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 920;
  canvas.height = 1180;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#0b1215";
  ctx.font = "bold 42px Arial, sans-serif";
  ctx.fillText("CROMA ELECTRONICS", 70, 100);

  ctx.font = "24px Arial, sans-serif";
  ctx.fillText("Tax Invoice / Retail Receipt", 70, 148);
  ctx.fillText("Invoice No: CRM-2026-7841", 70, 210);
  ctx.fillText("Invoice Date: 15 Dec 2026", 70, 250);

  ctx.strokeStyle = "#222222";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(70, 285);
  ctx.lineTo(850, 285);
  ctx.stroke();

  ctx.font = "bold 24px Arial, sans-serif";
  ctx.fillText("Item Description", 70, 330);
  ctx.fillText("Qty", 540, 330);
  ctx.fillText("Amount", 710, 330);

  ctx.font = "24px Arial, sans-serif";
  ctx.fillText("Sony WH-1000XM5 Headphones", 70, 390);
  ctx.fillText("1", 550, 390);
  ctx.fillText("Rs. 24000.00", 675, 390);

  ctx.fillText("USB-C Fast Charging Adapter", 70, 440);
  ctx.fillText("1", 550, 440);
  ctx.fillText("Rs. 1990.00", 690, 440);

  ctx.beginPath();
  ctx.moveTo(70, 490);
  ctx.lineTo(850, 490);
  ctx.stroke();

  ctx.fillText("Subtotal:", 70, 545);
  ctx.fillText("Rs. 25990.00", 675, 545);

  ctx.fillText("Discount:", 70, 595);
  ctx.fillText("Rs. 1000.00", 690, 595);

  ctx.fillText("GST 18%:", 70, 645);
  ctx.fillText("Rs. 4498.20", 690, 645);

  ctx.beginPath();
  ctx.moveTo(70, 685);
  ctx.lineTo(850, 685);
  ctx.stroke();

  ctx.font = "bold 30px Arial, sans-serif";
  ctx.fillText("Grand Total:", 70, 740);
  ctx.fillText("Rs. 29488.20", 650, 740);

  ctx.font = "23px Arial, sans-serif";
  ctx.fillText("1 Year Manufacturer Warranty included.", 70, 840);
  ctx.fillText("Returnable within 14 days from purchase date.", 70, 885);
  ctx.fillText("Thank you for shopping with Croma!", 70, 965);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode sample PNG receipt."))),
      "image/png"
    );
  });

  return new File([blob], "Sample_Croma_Receipt.png", { type: "image/png" });
}

function sourceBadgeLabel(result: OCRResult | null): string {
  if (!result) return "";
  if (result.extractionSource === "pdf_text") return "PDF Text";
  if (result.extractionSource === "pdf_ocr") return "PDF + OCR";
  return "Tesseract OCR";
}

export function SmartScannerPage() {
  const { addPurchase } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialManual = searchParams.get("mode") === "manual";
  const [dragActive, setDragActive] = useState(false);
  const [ocrState, setOcrState] = useState<"idle" | "processing" | "review" | "error" | "manual">(
    initialManual ? "manual" : "idle"
  );
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState(
    "Upload a receipt image or PDF to run OCR and field extraction."
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preprocessMode, setPreprocessMode] = useState<PreprocessMode>("auto");

  const [queue, setQueue] = useState<OCRResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);
  const [showTextInspector, setShowTextInspector] = useState(false);
  const [textViewTab, setTextViewTab] = useState<"cleaned" | "raw">("cleaned");
  const [saving, setSaving] = useState(false);

  const ocrResult = queue[activeIndex] ?? null;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ScannerFormValues>({
    resolver: zodResolver(scannerSchema),
    defaultValues: emptyFormValues(initialManual),
  });

  const watchedWarrantyDuration = watch("warrantyDuration");
  const watchedWarrantyStart = watch("warrantyStartDate");
  const watchedCurrency = watch("currency");

  useEffect(() => {
    if (searchParams.get("mode") === "manual") {
      setOcrState("manual");
      reset(emptyFormValues(true));
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, reset]);

  // Auto-calculate expiry ONLY when both explicit start date and duration exist
  useEffect(() => {
    const months = parseWarrantyMonthsInput(watchedWarrantyDuration || "");
    if (months > 0 && watchedWarrantyStart) {
      const computed = calculateWarrantyExpiry({
        startDate: watchedWarrantyStart,
        durationMonths: months,
      });
      if (computed) setValue("warrantyExpiryDate", computed);
    }
  }, [watchedWarrantyDuration, watchedWarrantyStart, setValue]);

  // Clean up object URLs on unmount or queue replacement
  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, [queue]);

  const selectQueueItem = (idx: number, items = queue) => {
    const target = items[idx];
    if (!target) {
      setOcrState("idle");
      setActiveIndex(0);
      setPage(1);
      reset(emptyFormValues(false));
      return;
    }
    setActiveIndex(idx);
    setPage(1);
    setOcrState("review");
    reset(ocrResultToFormValues(target));
  };

  const handleFiles = async (files: FileList | File[] | null, modeOverride?: PreprocessMode) => {
    if (!files || files.length === 0) return;

    const list = Array.from(files);
    const validFiles: File[] = [];

    for (const file of list) {
      const check = await validateReceiptFile(file, MAX_RECEIPT_FILE_BYTES);
      if (!check.valid) {
        toast.error(`Cannot process ${file.name}`, {
          description: check.errorMessage,
        });
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) {
      setErrorMessage("No valid JPG, JPEG, PNG, WEBP, or PDF files were uploaded.");
      if (!ocrResult) setOcrState("error");
      return;
    }

    const modeToUse = modeOverride ?? preprocessMode;
    setOcrState("processing");
    setErrorMessage(null);
    setProgress(4);
    setPage(1);
    setStatusMessage(`Preparing ${validFiles[0].name}...`);

    const results: OCRResult[] = [];
    const failedMessages: string[] = [];

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      try {
        const extracted = await processReceiptDocument(file, {
          preprocessMode: modeToUse,
          onProgress: (ev: ScanProgressEvent) => {
            const overall = Math.round(((i + ev.progress / 100) / validFiles.length) * 100);
            setProgress(overall);
            setStatusMessage(
              validFiles.length > 1
                ? `[${i + 1}/${validFiles.length}] ${ev.message}`
                : ev.message
            );
          },
        });
        results.push(extracted);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to process ${file.name}.`;
        failedMessages.push(msg);
        toast.error(`Scan failed: ${file.name}`, { description: msg });
      }
    }

    if (results.length === 0) {
      setOcrState("error");
      setProgress(0);
      setErrorMessage(failedMessages[0] ?? "OCR failed to extract text from the uploaded file.");
      setStatusMessage("Processing failed. Try another image, preprocessing mode, or Manual Entry.");
      return;
    }

    setQueue(results);
    setActiveIndex(0);
    setOcrState("review");
    setProgress(100);
    setStatusMessage(
      results[0].extractionSource === "pdf_text"
        ? `Extracted embedded text from ${results[0].pageCount} PDF page(s) — OCR skipped.`
        : `Recognized text via ${sourceBadgeLabel(results[0])} (${results[0].overallConfidence}% avg confidence).`
    );
    reset(ocrResultToFormValues(results[0]));

    if (failedMessages.length > 0) {
      toast.warning(`Processed ${results.length} file(s); ${failedMessages.length} failed.`);
    } else {
      toast.success("Extraction complete", {
        description:
          results.length === 1
            ? `Review extracted fields from ${results[0].fileName} before saving.`
            : `Processed ${results.length} receipts into review queue.`,
      });
    }
  };

  const handleRescanActive = async (modeOverride: PreprocessMode) => {
    if (!ocrResult?.sourceFile) return;
    setPreprocessMode(modeOverride);
    await handleFiles([ocrResult.sourceFile], modeOverride);
  };

  const handleScanSampleImage = async () => {
    try {
      const sampleFile = await createSampleReceiptPngFile();
      await handleFiles([sampleFile]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not generate test receipt image.";
      toast.error(msg);
    }
  };

  const handleManualEntry = () => {
    setOcrState("manual");
    setErrorMessage(null);
    setStatusMessage("Manual purchase form active.");
    reset(emptyFormValues(true));
    toast.info("Manual entry mode enabled");
  };

  const onSubmit = async (values: ScannerFormValues) => {
    const parsedOriginalAmount = parseUserAmount(values.amount);
    if (!parsedOriginalAmount || parsedOriginalAmount <= 0) {
      toast.error("Enter a valid positive purchase amount");
      return;
    }

    const baseInrAmount = convertToBaseInr(parsedOriginalAmount, values.currency);
    const months = parseWarrantyMonthsInput(values.warrantyDuration || "");
    const wStart = months > 0 ? values.warrantyStartDate || "" : "";
    const wExpiry =
      months > 0
        ? values.warrantyExpiryDate ||
          calculateWarrantyExpiry({ startDate: wStart, durationMonths: months })
        : values.warrantyExpiryDate || "";

    setSaving(true);
    try {
      await addPurchase(
        {
          productName: values.productName.trim(),
          vendor: values.vendor.trim(),
          invoiceNumber: values.invoiceNumber?.trim() || "",
          purchaseDate: values.purchaseDate,
          amount: baseInrAmount,
          currency: values.currency,
          originalAmount: parsedOriginalAmount,
          category: values.category,
          paymentMethod: values.paymentMethod?.trim() || undefined,
          subtotal: ocrState !== "manual" ? ocrResult?.extracted.subtotalAmount ?? null : null,
          taxAmount: ocrState !== "manual" ? ocrResult?.extracted.taxAmount ?? null : null,
          discountAmount: ocrState !== "manual" ? ocrResult?.extracted.discountAmount ?? null : null,
          ocrData:
            ocrState !== "manual" && ocrResult
              ? {
                  confidence: ocrResult.extracted.confidence,
                  overallConfidence: ocrResult.overallConfidence,
                  extractionSource: ocrResult.extractionSource,
                  preprocessMode: ocrResult.preprocessModeUsed,
                }
              : null,
          warrantyDurationMonths: months,
          warrantyProvider: values.warrantyProvider?.trim() || undefined,
          warrantyStartDate: wStart,
          warrantyExpiryDate: wExpiry,
          returnPeriodDays: ocrState !== "manual" ? ocrResult?.fields.returnPeriodDays ?? null : null,
          returnDeadline: values.returnDeadline || "",
          receiptFileName:
            ocrState === "manual"
              ? `${values.vendor.trim().replace(/\s+/g, "_") || "manual"}_${values.purchaseDate}.txt`
              : ocrResult?.fileName ?? "receipt",
          receiptFileType: ocrState === "manual" ? "pdf" : ocrResult?.fileType ?? "jpg",
          receiptFileSize: ocrState === "manual" ? "—" : ocrResult?.fileSize ?? "—",
          receiptPreviewDataUrl: ocrState === "manual" ? undefined : ocrResult?.previewDataUrl,
          lineItems: ocrState !== "manual" ? ocrResult?.extracted.items : undefined,
          rawOcrText: ocrState !== "manual" ? ocrResult?.rawText : undefined,
          ocrExtracted: ocrState !== "manual",
          extractionSource:
            ocrState === "manual" ? "manual" : ocrResult?.extractionSource ?? "ocr",
          notes: values.notes?.trim() || undefined,
        },
        ocrState !== "manual" ? ocrResult?.sourceFile : undefined
      );

      toast.success("Purchase saved to Receipt Vault", {
        description: `${values.productName} is now synced to Supabase.`,
      });

      if (ocrState !== "manual" && queue.length > 1) {
        const remaining = queue.filter((_, idx) => idx !== activeIndex);
        setQueue(remaining);
        selectQueueItem(0, remaining);
        return;
      }

      navigate("/vault");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save receipt to Supabase.";
      toast.error("Save failed", { description: msg });
    } finally {
      setSaving(false);
    }
  };

  const activePagePreview =
    ocrResult && ocrState !== "manual"
      ? ocrResult.pagePreviews[page - 1] || ocrResult.previewUrl || ocrResult.previewDataUrl
      : undefined;

  const activePageTextData =
    ocrResult && ocrResult.pages[page - 1] ? ocrResult.pages[page - 1] : null;

  const confidenceLabel = (score: number | undefined) => {
    if (!score || score <= 0) return null;
    return `${score}%`;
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
            Upload any receipt image or PDF for real Tesseract OCR &amp; text extraction.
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
              Supports JPG, JPEG, PNG, WEBP, and PDF • Up to 25 MB each
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />

          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={ocrState === "processing"}
              onClick={() => fileInputRef.current?.click()}
            >
              Browse Files
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={ocrState === "processing"}
              onClick={() => void handleScanSampleImage()}
            >
              Scan Sample PNG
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
                Processing...
              </span>
            ) : ocrState === "error" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-1 text-[12px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">
                <AlertTriangle size={13} />
                Failed
              </span>
            ) : ocrState === "manual" ? (
              <StatusBadge status="none" label="Manual Mode" />
            ) : ocrState === "idle" ? (
              <StatusBadge status="none" label="Ready" />
            ) : (
              <StatusBadge status="review" label={sourceBadgeLabel(ocrResult)} />
            )}
          </div>

          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-3 text-[12px] font-medium text-[#046307] dark:text-[#34d399]">
              <span className="flex items-center gap-2 min-w-0">
                {ocrState === "error" ? (
                  <AlertTriangle size={16} className="shrink-0 text-red-600" />
                ) : ocrState === "idle" ? (
                  <ScanLine size={16} className="shrink-0 text-[var(--text-secondary)]" />
                ) : (
                  <CheckCircle2 size={16} className="shrink-0" />
                )}
                <span className="truncate text-[var(--text-primary)]">
                  {ocrState === "manual"
                    ? "Manual purchase form active"
                    : ocrResult
                    ? `${ocrResult.fileName} (${ocrResult.pageCount}p)`
                    : "Waiting for receipt upload"}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                {ocrState === "manual" || !ocrResult ? "—" : ocrResult.fileSize}
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#d1fae5] dark:bg-[#1a472a]">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-200",
                  ocrState === "error" ? "bg-red-500" : "bg-[#00b571]"
                )}
                style={{ width: `${ocrState === "manual" ? 100 : progress}%` }}
              />
            </div>

            <p className="text-[12.5px] text-[var(--text-secondary)]">
              {ocrState === "error" && errorMessage ? errorMessage : statusMessage}
            </p>

            {/* Preprocessing selector & retry */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-divider)] pt-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="preprocess-mode"
                  className="text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Preprocess:
                </label>
                <select
                  id="preprocess-mode"
                  value={preprocessMode}
                  disabled={ocrState === "processing"}
                  onChange={(e) => setPreprocessMode(e.target.value as PreprocessMode)}
                  className="h-7 rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--text-primary)]"
                >
                  {PREPROCESS_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {ocrResult?.sourceFile && ocrState === "review" && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRescanActive(preprocessMode)}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border-default)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <RefreshCw size={12} />
                    Re-scan
                  </button>
                  {ocrResult.preprocessModeUsed !== "original" &&
                    ocrResult.preprocessModeUsed !== "none" && (
                      <button
                        type="button"
                        onClick={() => void handleRescanActive("original")}
                        className="rounded-[6px] px-2 py-1 text-[11px] font-medium text-[#046307] hover:bg-[#d1fae5]/60 dark:text-[#34d399]"
                      >
                        Try Original
                      </button>
                    )}
                </div>
              )}
            </div>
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
                  const nextIdx = Math.min(activeIndex, Math.max(0, next.length - 1));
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

      {/* Warnings Bar */}
      {ocrResult && ocrState === "review" && ocrResult.warnings.length > 0 && (
        <div className="rounded-[10px] border border-amber-200 bg-amber-50/80 px-4 py-3 text-[12.5px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <ul className="space-y-0.5">
              {ocrResult.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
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

          <div className="my-4 flex min-h-[400px] items-center justify-center overflow-auto rounded-[8px] border border-[var(--border-header)] bg-[var(--bg-dropzone)] p-4">
            {activePagePreview ? (
              <img
                src={activePagePreview}
                alt={`Preview of ${ocrResult?.fileName ?? "receipt"} page ${page}`}
                style={{ transform: `scale(${zoom / 100})` }}
                className="max-h-[400px] rounded-[6px] object-contain shadow-sm transition-transform duration-150"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-center text-[var(--text-secondary)]">
                <FileText size={32} className="opacity-45" />
                <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  {ocrState === "manual" ? "Manual Entry Mode" : "No document loaded"}
                </p>
                <p className="max-w-[240px] text-[12px]">
                  {ocrState === "manual"
                    ? "Fill out your purchase details on the right or upload a receipt above."
                    : "Upload a JPG, JPEG, PNG, WEBP, or PDF receipt to inspect and extract its fields."}
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              {ocrResult
                ? `Page ${page} of ${ocrResult.pageCount}${
                    activePageTextData
                      ? ` • ${activePageTextData.source === "pdf_text" ? "Embedded Text" : "OCR"}`
                      : ""
                  }`
                : "Page 0 of 0"}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={!ocrResult || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!ocrResult || page >= ocrResult.pageCount}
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border-ai-banner)] bg-[var(--bg-ai-banner)] px-4 py-3 text-[#1a472a] dark:text-[#d1fae5]">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles size={18} className="shrink-0 text-[#00b571]" />
                <p className="text-[13px]">
                  {ocrState === "manual"
                    ? "Manual Entry mode: fill in your purchase and warranty details below."
                    : ocrState === "review" && ocrResult
                    ? `Extracted via ${sourceBadgeLabel(ocrResult)}. Missing fields are left blank — review and edit before saving.`
                    : "No receipt scanned yet. Upload a file or switch to Manual Entry."}
                </p>
              </div>
              {ocrResult && ocrState === "review" && (
                <button
                  type="button"
                  onClick={() => setShowTextInspector((v) => !v)}
                  className="shrink-0 text-[12px] font-medium underline underline-offset-2 hover:opacity-80"
                >
                  {showTextInspector ? "Hide OCR Text" : "Inspect OCR Text"}
                </button>
              )}
            </div>

            {/* Expandable Extracted OCR Text Inspector */}
            {showTextInspector && ocrResult && ocrState === "review" && (
              <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTextViewTab("cleaned")}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[11px] font-medium",
                        textViewTab === "cleaned"
                          ? "bg-[#1a472a] text-white"
                          : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      )}
                    >
                      Cleaned Text
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextViewTab("raw")}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[11px] font-medium",
                        textViewTab === "raw"
                          ? "bg-[#1a472a] text-white"
                          : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      )}
                    >
                      Raw OCR Text
                    </button>
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    Avg confidence: {ocrResult.overallConfidence}%
                    {ocrResult.preprocessModeUsed !== "none"
                      ? ` • Mode: ${ocrResult.preprocessModeUsed}`
                      : ""}
                  </span>
                </div>

                <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-[6px] border border-[var(--border-divider)] bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)]">
                  {(textViewTab === "cleaned"
                    ? activePageTextData?.cleanedText ?? ocrResult.cleanedText
                    : activePageTextData?.text ?? ocrResult.rawText) || "(No text recognized)"}
                </pre>

                {ocrResult.extracted.items.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                      Detected Items ({ocrResult.extracted.items.length}) — click to use as Product Name:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {ocrResult.extracted.items.map((item, idx) => (
                        <button
                          key={`${item.name}-${idx}`}
                          type="button"
                          onClick={() => setValue("productName", item.name)}
                          className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:border-[#00b571]"
                        >
                          {item.name}
                          {item.totalPrice ? ` (${item.totalPrice})` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(ocrResult.extracted.subtotalAmount !== null ||
                  ocrResult.extracted.taxAmount !== null ||
                  ocrResult.extracted.discountAmount !== null) && (
                  <div className="flex flex-wrap gap-3 border-t border-[var(--border-divider)] pt-2 text-[11px] text-[var(--text-secondary)]">
                    {ocrResult.extracted.subtotalAmount !== null && (
                      <span>Subtotal: {ocrResult.extracted.subtotalAmount}</span>
                    )}
                    {ocrResult.extracted.discountAmount !== null && (
                      <span>Discount: {ocrResult.extracted.discountAmount}</span>
                    )}
                    {ocrResult.extracted.taxAmount !== null && (
                      <span>Tax: {ocrResult.extracted.taxAmount}</span>
                    )}
                    {ocrResult.extracted.totalAmount !== null && (
                      <span className="font-medium text-[var(--text-primary)]">
                        Detected Total: {ocrResult.extracted.totalAmount}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Product Name</label>
                  {ocrState === "review" && confidenceLabel(ocrResult?.confidence.productName) && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      OCR • {confidenceLabel(ocrResult?.confidence.productName)}
                    </span>
                  )}
                </div>
                <input
                  {...register("productName")}
                  placeholder="Enter or confirm primary product name"
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.productName && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.productName.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Vendor / Merchant</label>
                  {ocrState === "review" && confidenceLabel(ocrResult?.confidence.vendor) && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      OCR • {confidenceLabel(ocrResult?.confidence.vendor)}
                    </span>
                  )}
                </div>
                <input
                  {...register("vendor")}
                  placeholder="Store or seller name"
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.vendor && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.vendor.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Invoice Number</label>
                  {ocrState === "review" && confidenceLabel(ocrResult?.confidence.invoiceNumber) && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      OCR • {confidenceLabel(ocrResult?.confidence.invoiceNumber)}
                    </span>
                  )}
                </div>
                <input
                  {...register("invoiceNumber")}
                  placeholder="Optional if missing on receipt"
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">Purchase Date</label>
                  {ocrState === "review" && confidenceLabel(ocrResult?.confidence.purchaseDate) && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      OCR • {confidenceLabel(ocrResult?.confidence.purchaseDate)}
                    </span>
                  )}
                </div>
                <input
                  type="date"
                  {...register("purchaseDate")}
                  className="h-[38px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
                {errors.purchaseDate && (
                  <p className="mt-1 text-[12px] text-red-600">{errors.purchaseDate.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                  <label className="text-[var(--text-primary)]">
                    Total Amount ({watchedCurrency})
                  </label>
                  {ocrState === "review" && confidenceLabel(ocrResult?.confidence.amount) && (
                    <span className="text-[#046307] dark:text-[#34d399]">
                      OCR • {confidenceLabel(ocrResult?.confidence.amount)}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label="Receipt currency"
                    {...register("currency")}
                    className="h-[38px] rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-2 text-[13px] font-medium text-[var(--text-primary)]"
                  >
                    {CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <input
                    {...register("amount")}
                    placeholder="e.g. 24999.00"
                    className="h-[38px] flex-1 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] tabular-nums text-[var(--text-primary)]"
                  />
                </div>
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
                  placeholder="Blank if not mentioned (e.g. 12 Months)"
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
                  placeholder="Optional (e.g. Brand Official Care)"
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
              <Button type="submit" variant="primary" size="md" disabled={saving}>
                {saving
                  ? "Saving..."
                  : ocrState !== "manual" && queue.length > 1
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
