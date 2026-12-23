/**
 * 7-Stage OCR Pipeline for Recipio:
 *
 * 1. Image acquisition       — receive uploaded image File or rendered PDF canvas
 * 2. Image validation        — verify MIME type, size, binary header signature
 * 3. Image preprocessing     — adaptive resize/grayscale/contrast/denoise/threshold/deskew
 * 4. OCR execution           — process via managed Tesseract.js worker
 *                              (falls back to original image if preprocessing hurts quality!)
 * 5. Text recognition        — retrieve extracted text & recognition confidence
 * 6. Post-processing         — clean OCR artifacts and normalize whitespace
 * 7. Information extraction  — pass cleaned text to Regex/parsing module
 */

import { cleanOcrText, parseReceiptText } from "@/extraction/receiptParser";
import {
  analyzeImageQuality,
  loadImageFileToCanvas,
  preprocessCanvasForOcr,
} from "@/processing/imageProcessor";
import type {
  ImageQualityMetrics,
  OCRResult,
  PreprocessMode,
  ScanProgressEvent,
} from "@/types/recipio";
import { calculateReturnDeadline, calculateWarrantyExpiry } from "@/warranty/warrantyEngine";
import { formatBytes, validateReceiptFile } from "@/utils/validation";
import { tesseractWorkerManager } from "./tesseractWorker";

export interface CanvasOcrOptions {
  preprocessMode?: PreprocessMode;
  allowFallbackToOriginal?: boolean;
  onProgress?: (stagePct: number, message: string) => void;
}

export interface CanvasOcrOutput {
  rawText: string;
  cleanedText: string;
  confidence: number;
  modeUsed: PreprocessMode;
  metrics: ImageQualityMetrics;
  warnings: string[];
}

/** Counts alphanumeric characters to compare OCR readability between passes. */
function countReadableChars(text: string): number {
  return (text.match(/[A-Za-z0-9]/g) ?? []).length;
}

/**
 * Runs OCR on an HTMLCanvasElement (shared by both uploaded images AND rendered PDF pages).
 * In `"auto"` mode, if preprocessed output yields low confidence or sparse text,
 * it automatically retries using the un-thresholded original canvas and keeps the winner!
 */
export async function runOcrOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  options: CanvasOcrOptions = {}
): Promise<CanvasOcrOutput> {
  const mode = options.preprocessMode ?? "auto";
  const allowFallback = options.allowFallbackToOriginal ?? mode === "auto";
  const warnings: string[] = [];

  options.onProgress?.(10, "Analyzing image quality & preprocessing...");
  const prepared = preprocessCanvasForOcr(sourceCanvas, mode);

  if (prepared.metrics.isBlurry) {
    warnings.push("Image appears blurry; OCR accuracy may be reduced. Try a sharper photo.");
  }
  if (prepared.metrics.isLowLight) {
    warnings.push("Low lighting detected; adaptive contrast enhancement was applied.");
  }

  options.onProgress?.(22, "Running Tesseract OCR...");
  const primary = await tesseractWorkerManager.recognize(
    prepared.canvas,
    (pct, status) => {
      const mapped = 22 + Math.round((pct / 100) * 58);
      options.onProgress?.(mapped, status);
    },
    { rotateAuto: true }
  );

  let bestText = primary.text;
  let bestConfidence = primary.confidence;
  let bestMode: PreprocessMode = prepared.modeUsed;

  const primaryChars = countReadableChars(primary.text);
  const shouldRetryOriginal =
    allowFallback &&
    mode !== "original" &&
    prepared.operationsApplied.some((op) => op !== "resize-down" && op !== "upscale") &&
    (primary.confidence < 62 || primaryChars < 25);

  if (shouldRetryOriginal) {
    options.onProgress?.(82, "Low confidence — retrying with original image...");
    const origPrepared = preprocessCanvasForOcr(sourceCanvas, "original");
    const fallback = await tesseractWorkerManager.recognize(
      origPrepared.canvas,
      (pct, status) => {
        const mapped = 82 + Math.round((pct / 100) * 16);
        options.onProgress?.(mapped, status);
      },
      { rotateAuto: true }
    );

    const fallbackChars = countReadableChars(fallback.text);
    const primaryScore = primary.confidence * 0.7 + Math.min(100, primaryChars) * 0.3;
    const fallbackScore = fallback.confidence * 0.7 + Math.min(100, fallbackChars) * 0.3;

    if (fallbackScore > primaryScore) {
      bestText = fallback.text;
      bestConfidence = fallback.confidence;
      bestMode = "original";
      warnings.push("Original image produced clearer text than preprocessing and was used automatically.");
    }
  }

  const cleanedText = cleanOcrText(bestText);
  if (countReadableChars(cleanedText) < 10) {
    warnings.push("Very little readable text was detected. You may switch preprocessing mode or enter details manually.");
  }

  options.onProgress?.(100, "OCR complete");

  return {
    rawText: bestText,
    cleanedText,
    confidence: bestConfidence,
    modeUsed: bestMode,
    metrics: prepared.metrics ?? analyzeImageQuality(sourceCanvas),
    warnings,
  };
}

/**
 * Full 7-stage image receipt pipeline: returns a normalized `OCRResult` ready for review UI.
 */
export async function processImageReceipt(
  file: File,
  options: {
    preprocessMode?: PreprocessMode;
    onProgress?: (event: ScanProgressEvent) => void;
  } = {}
): Promise<OCRResult> {
  const report = (event: ScanProgressEvent) => options.onProgress?.(event);

  // Stage 1: Acquisition
  report({ stage: "acquiring", progress: 4, message: `Loading ${file.name}...` });

  // Stage 2: Validation
  report({ stage: "validating", progress: 10, message: "Validating image type, size, and format..." });
  const validation = await validateReceiptFile(file);
  if (!validation.valid || !validation.fileType || validation.isPdf) {
    throw new Error(validation.errorMessage ?? "Invalid image file.");
  }

  // Stage 3: Load & decode image
  report({ stage: "preprocessing", progress: 18, message: "Preparing image for OCR..." });
  const loaded = await loadImageFileToCanvas(file);

  // Stages 4 & 5: OCR Execution + Text Recognition
  report({ stage: "ocr_initializing", progress: 24, message: "Starting Tesseract OCR worker..." });
  const ocr = await runOcrOnCanvas(loaded.canvas, {
    preprocessMode: options.preprocessMode ?? "auto",
    onProgress: (stagePct, message) => {
      const mapped = 24 + Math.round((stagePct / 100) * 62);
      report({
        stage: stagePct < 20 ? "preprocessing" : "ocr_recognizing",
        progress: mapped,
        message,
        page: 1,
        totalPages: 1,
      });
    },
  });

  // Stage 6: Post-processing
  report({ stage: "post_processing", progress: 90, message: "Cleaning extracted receipt text..." });

  // Stage 7: Information Extraction
  report({ stage: "parsing", progress: 95, message: "Extracting merchant, date, amount, and policies..." });
  const extracted = parseReceiptText(ocr.rawText);

  const allWarnings = Array.from(new Set([...ocr.warnings, ...extracted.warnings]));
  const previewUrl = URL.createObjectURL(file);

  // Map extracted data to form fields WITHOUT fabricating missing values
  const purchaseDate = extracted.purchaseDate ?? "";
  const warrantyMonths = extracted.warrantyDuration?.durationMonths ?? 0;
  const warrantyStartDate = warrantyMonths > 0 ? purchaseDate : "";
  const warrantyExpiryDate =
    extracted.warrantyDuration?.explicitExpiryDate ??
    (warrantyMonths > 0 && warrantyStartDate
      ? calculateWarrantyExpiry({ startDate: warrantyStartDate, durationMonths: warrantyMonths })
      : "");

  const returnPeriodDays = extracted.returnPeriod?.nonReturnable
    ? 0
    : extracted.returnPeriod?.periodDays ?? null;
  const returnDeadline = extracted.returnPeriod?.nonReturnable
    ? ""
    : extracted.returnPeriod?.explicitDeadline ??
      (purchaseDate && returnPeriodDays !== null && returnPeriodDays > 0
        ? calculateReturnDeadline(purchaseDate, returnPeriodDays)
        : "");

  const primaryProductName = extracted.items[0]?.name ?? "";

  report({ stage: "complete", progress: 100, message: "Receipt scan complete." });

  return {
    fileName: file.name,
    fileSize: formatBytes(file.size),
    fileType: validation.fileType,
    mimeType: validation.mimeType ?? file.type,
    sourceFile: file,
    extractionSource: "ocr",
    previewUrl,
    previewDataUrl: loaded.previewDataUrl,
    pagePreviews: loaded.previewDataUrl ? [loaded.previewDataUrl] : [],
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
        source: "ocr",
        text: ocr.rawText,
        cleanedText: ocr.cleanedText,
        confidence: ocr.confidence,
        previewDataUrl: loaded.previewDataUrl,
        usedPreprocessMode: ocr.modeUsed,
      },
    ],
    rawText: ocr.rawText,
    cleanedText: ocr.cleanedText,
    overallConfidence: ocr.confidence,
    preprocessModeUsed: ocr.modeUsed,
    qualityMetrics: ocr.metrics,
    warnings: allWarnings,
    extracted,
    fields: {
      productName: primaryProductName,
      vendor: extracted.merchantName ?? "",
      invoiceNumber: extracted.invoiceNumber ?? "",
      purchaseDate,
      amount: extracted.totalAmount !== null ? String(extracted.totalAmount) : "",
      currency: extracted.currency ?? "INR",
      category: extracted.suggestedCategory ?? "Others",
      warrantyDurationMonths: warrantyMonths,
      warrantyStartDate,
      warrantyExpiryDate,
      returnPeriodDays,
      returnDeadline,
      warrantyProvider: extracted.warrantyDuration?.provider ?? "",
      notes:
        extracted.items.length > 1
          ? `Detected items: ${extracted.items.map((i) => i.name).join(", ")}`
          : "",
    },
    confidence: {
      productName: extracted.confidence.items,
      vendor: extracted.confidence.merchantName,
      invoiceNumber: extracted.confidence.invoiceNumber,
      purchaseDate: extracted.confidence.purchaseDate,
      amount: extracted.confidence.totalAmount,
    },
  };
}
