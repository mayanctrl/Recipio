/**
 * PDF Document Processor (using PDF.js — `pdfjs-dist`).
 *
 * Kept intentionally separate from `imageProcessor.ts`.
 * Handles TWO distinct PDF types plus mixed documents:
 *
 * Case A — Text-based PDF:
 *   Extracts embedded vector text directly with PDF.js (preserving lines via Y-coordinate
 *   grouping) and SKIPS OCR completely (fast, 100% accurate, zero WASM overhead).
 *
 * Case B — Scanned PDF (or pages with little/no embedded text):
 *   Renders each scanned page onto an HTMLCanvasElement at ~2x scale (clamped safely)
 *   and passes the rendered image through the OCR pipeline (`runOcrOnCanvas`),
 *   preserving the exact relationship between extracted text and its page number.
 *
 * Mixed PDFs (e.g., Page 1 digital invoice, Page 2 scanned warranty card):
 *   Evaluated per page so text pages skip OCR while scanned pages use OCR.
 */

import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { cleanOcrText, parseReceiptText } from "@/extraction/receiptParser";
import { runOcrOnCanvas } from "@/ocr/ocrPipeline";
import { generateThumbnailDataUrl } from "@/processing/imageProcessor";
import type {
  OCRResult,
  PreprocessMode,
  ProcessedPageResult,
  ScanProgressEvent,
} from "@/types/recipio";
import { calculateReturnDeadline, calculateWarrantyExpiry } from "@/warranty/warrantyEngine";
import {
  formatBytes,
  MAX_PDF_PAGES_FOR_OCR,
  MAX_PDF_PAGES_FOR_TEXT,
  validateReceiptFile,
} from "@/utils/validation";

// Configure PDF.js worker once using Vite's bundled asset URL (works offline & in production)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MIN_EMBEDDED_CHARS_PER_PAGE = 40;
const MIN_READABLE_WORDS_PER_PAGE = 6;
const PDF_OCR_RENDER_SCALE = 2.0; // ~144–150 DPI equivalent for sharp Tesseract text
const PDF_PREVIEW_RENDER_SCALE = 1.4;
const MAX_PDF_RENDER_DIMENSION = 2200;

interface TextItemLike {
  str?: string;
  transform?: number[]; // [a, b, c, d, tx, ty]
  hasEOL?: boolean;
}

/**
 * Reconstructs natural reading lines from PDF.js text items by clustering
 * items that share nearly the same baseline Y coordinate (`transform[5]`)
 * and sorting left-to-right (`transform[4]`).
 */
export function reconstructLinesFromPdfTextItems(items: TextItemLike[]): string {
  const positioned: Array<{ text: string; x: number; y: number }> = [];

  for (const item of items) {
    const str = item.str ?? "";
    if (!str.trim()) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    positioned.push({ text: str, x, y });
  }

  if (positioned.length === 0) return "";

  // PDF coordinate Y increases upward, so sort top-to-bottom (descending Y)
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: Array<{ y: number; segments: Array<{ x: number; text: string }> }> = [];
  const Y_TOLERANCE = 4; // pt

  for (const seg of positioned) {
    const existing = lines.find((line) => Math.abs(line.y - seg.y) <= Y_TOLERANCE);
    if (existing) {
      existing.segments.push({ x: seg.x, text: seg.text });
    } else {
      lines.push({ y: seg.y, segments: [{ x: seg.x, text: seg.text }] });
    }
  }

  return lines
    .map((line) =>
      line.segments
        .sort((a, b) => a.x - b.x)
        .map((s) => s.text)
        .join(" ")
        .replace(/[ \t]{2,}/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

/** Determines whether embedded PDF text is genuinely readable (Case A) vs empty/garbage (Case B). */
function hasReadableEmbeddedText(text: string): boolean {
  const cleaned = cleanOcrText(text);
  const alnumCount = (cleaned.match(/[A-Za-z0-9]/g) ?? []).length;
  const wordCount = cleaned
    .split(/\s+/)
    .filter((token) => /[A-Za-z0-9]{2,}/.test(token)).length;

  return alnumCount >= MIN_EMBEDDED_CHARS_PER_PAGE && wordCount >= MIN_READABLE_WORDS_PER_PAGE;
}

/** Renders a single PDF page to an HTMLCanvasElement safely clamped against huge media boxes. */
async function renderPdfPageToCanvas(
  page: pdfjsLib.PDFPageProxy,
  targetScale: number
): Promise<HTMLCanvasElement> {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxBaseDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const safeScale = Math.min(targetScale, MAX_PDF_RENDER_DIMENSION / maxBaseDim);
  const viewport = page.getViewport({ scale: Math.max(0.5, safeScale) });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Unable to initialize 2D canvas context for PDF rendering.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvas, viewport }).promise;
  return canvas;
}

/**
 * Full PDF processing entry point supporting text-based PDFs (Case A),
 * scanned multi-page PDFs (Case B), and mixed PDFs.
 */
export async function processPdfReceipt(
  file: File,
  options: {
    preprocessMode?: PreprocessMode;
    onProgress?: (event: ScanProgressEvent) => void;
  } = {}
): Promise<OCRResult> {
  const report = (event: ScanProgressEvent) => options.onProgress?.(event);
  const warnings: string[] = [];

  report({ stage: "acquiring", progress: 4, message: `Loading PDF ${file.name}...` });

  // Validate extension, MIME type, size, and "%PDF" header signature
  report({ stage: "validating", progress: 8, message: "Validating PDF document..." });
  const validation = await validateReceiptFile(file);
  if (!validation.valid || !validation.isPdf) {
    throw new Error(validation.errorMessage ?? "Invalid PDF file.");
  }

  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

  try {
    const arrayBuffer = await file.arrayBuffer();
    loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    pdfDoc = await loadingTask.promise;

    const totalDocPages = pdfDoc.numPages;
    if (totalDocPages <= 0) {
      throw new Error(`"${file.name}" contains no readable pages.`);
    }

    const pagesToInspect = Math.min(totalDocPages, MAX_PDF_PAGES_FOR_TEXT);
    if (totalDocPages > MAX_PDF_PAGES_FOR_TEXT) {
      warnings.push(
        `PDF has ${totalDocPages} pages. Only the first ${MAX_PDF_PAGES_FOR_TEXT} pages were inspected.`
      );
    }

    const pageResults: ProcessedPageResult[] = [];
    const pagePreviews: string[] = [];
    let textPageCount = 0;
    let ocrPageCount = 0;
    let ocrBudgetRemaining = MAX_PDF_PAGES_FOR_OCR;
    let lastPreprocessUsed: PreprocessMode | "none" = "none";

    for (let pageNum = 1; pageNum <= pagesToInspect; pageNum++) {
      const pageBasePct = 12 + Math.round(((pageNum - 1) / pagesToInspect) * 76);
      const pageSpanPct = Math.max(4, Math.round(76 / pagesToInspect));

      report({
        stage: "pdf_extracting",
        progress: pageBasePct,
        message: `Inspecting PDF page ${pageNum} of ${pagesToInspect}...`,
        page: pageNum,
        totalPages: pagesToInspect,
      });

      const page = await pdfDoc.getPage(pageNum);

      // Step 1: Attempt direct embedded text extraction (Case A)
      const textContent = await page.getTextContent();
      const embeddedRaw = reconstructLinesFromPdfTextItems(
        textContent.items as TextItemLike[]
      );

      if (hasReadableEmbeddedText(embeddedRaw)) {
        textPageCount++;
        const cleaned = cleanOcrText(embeddedRaw);

        // Render compact visual preview so Document Preview displays the actual PDF page
        let previewDataUrl = "";
        try {
          const previewCanvas = await renderPdfPageToCanvas(page, PDF_PREVIEW_RENDER_SCALE);
          previewDataUrl = generateThumbnailDataUrl(previewCanvas, 900, 0.8);
        } catch {
          // Non-fatal: embedded text already succeeded
        }

        pagePreviews.push(previewDataUrl);
        pageResults.push({
          pageNumber: pageNum,
          source: "pdf_text",
          text: embeddedRaw,
          cleanedText: cleaned,
          confidence: 98, // Embedded digital PDF text is exact
          previewDataUrl: previewDataUrl || undefined,
          usedPreprocessMode: "none",
        });

        page.cleanup();
        continue;
      }

      // Step 2: Scanned / image-only page -> render to canvas and run OCR (Case B)
      if (ocrBudgetRemaining <= 0) {
        warnings.push(
          `Skipped OCR on page ${pageNum} (limit of ${MAX_PDF_PAGES_FOR_OCR} scanned pages per PDF reached).`
        );
        page.cleanup();
        continue;
      }

      ocrBudgetRemaining--;
      ocrPageCount++;

      report({
        stage: "pdf_rendering",
        progress: pageBasePct + Math.round(pageSpanPct * 0.2),
        message: `Page ${pageNum} appears scanned — rendering for OCR...`,
        page: pageNum,
        totalPages: pagesToInspect,
      });

      const ocrCanvas = await renderPdfPageToCanvas(page, PDF_OCR_RENDER_SCALE);
      const previewDataUrl = generateThumbnailDataUrl(ocrCanvas, 900, 0.78);
      pagePreviews.push(previewDataUrl);

      const ocrOutput = await runOcrOnCanvas(ocrCanvas, {
        preprocessMode: options.preprocessMode ?? "auto",
        onProgress: (stagePct, statusMsg) => {
          report({
            stage: "ocr_recognizing",
            progress:
              pageBasePct +
              Math.round(pageSpanPct * 0.2) +
              Math.round((stagePct / 100) * pageSpanPct * 0.8),
            message: `Page ${pageNum}/${pagesToInspect}: ${statusMsg}`,
            page: pageNum,
            totalPages: pagesToInspect,
          });
        },
      });

      lastPreprocessUsed = ocrOutput.modeUsed;
      ocrOutput.warnings.forEach((w) => warnings.push(`Page ${pageNum}: ${w}`));

      pageResults.push({
        pageNumber: pageNum,
        source: "ocr",
        text: ocrOutput.rawText,
        cleanedText: ocrOutput.cleanedText,
        confidence: ocrOutput.confidence,
        previewDataUrl,
        usedPreprocessMode: ocrOutput.modeUsed,
      });

      page.cleanup();
    }

    // Combine per-page texts while preserving explicit page markers for multi-page inspection
    const combinedRawText =
      pageResults.length === 1
        ? pageResults[0].text
        : pageResults.map((p) => `--- Page ${p.pageNumber} (${p.source === "pdf_text" ? "PDF Text" : "OCR"}) ---\n${p.text}`).join("\n\n");

    const combinedCleanedText =
      pageResults.length === 1
        ? pageResults[0].cleanedText
        : pageResults
            .map((p) => `--- Page ${p.pageNumber} (${p.source === "pdf_text" ? "PDF Text" : "OCR"}) ---\n${p.cleanedText}`)
            .join("\n\n");

    // Parse full combined text without page divider headers confusing Regex
    const parseInput = pageResults.map((p) => p.text).join("\n\n");

    report({ stage: "parsing", progress: 93, message: "Extracting structured receipt fields..." });
    const extracted = parseReceiptText(parseInput);

    // Keep rawText with page markers so users can verify which page each value came from
    extracted.rawText = combinedRawText;
    extracted.cleanedText = combinedCleanedText;

    const overallConfidence =
      pageResults.length > 0
        ? Math.round(pageResults.reduce((sum, p) => sum + p.confidence, 0) / pageResults.length)
        : 0;

    const extractionSource =
      ocrPageCount === 0 && textPageCount > 0 ? "pdf_text" : "pdf_ocr";

    if (textPageCount > 0 && ocrPageCount > 0) {
      warnings.push(
        `Mixed PDF detected: ${textPageCount} page(s) read via embedded text, ${ocrPageCount} scanned page(s) processed via OCR.`
      );
    }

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
    const allWarnings = Array.from(new Set([...warnings, ...extracted.warnings]));

    report({ stage: "complete", progress: 100, message: "PDF processing complete." });

    return {
      fileName: file.name,
      fileSize: formatBytes(file.size),
      fileType: "pdf",
      mimeType: "application/pdf",
      sourceFile: file,
      extractionSource,
      previewDataUrl: pagePreviews.find(Boolean) || undefined,
      pagePreviews,
      pageCount: Math.max(1, pageResults.length),
      pages: pageResults,
      rawText: combinedRawText,
      cleanedText: combinedCleanedText,
      overallConfidence,
      preprocessModeUsed: lastPreprocessUsed,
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
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/password/i.test(rawMsg)) {
      throw new Error(`"${file.name}" is password-protected. Please upload an unlocked PDF.`);
    }
    if (/invalid pdf|format/i.test(rawMsg)) {
      throw new Error(`"${file.name}" could not be parsed as a valid PDF document.`);
    }
    throw new Error(`Failed to process PDF "${file.name}": ${rawMsg}`);
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore destroy errors
      }
    }
  }
}
