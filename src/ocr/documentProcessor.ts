/**
 * Unified Receipt Document Processor.
 *
 * Routes uploaded receipt files to the appropriate independent processor:
 * - PDFs  -> `processPdfReceipt` (Case A embedded text, Case B rendered page OCR)
 * - Images (JPG, JPEG, PNG, WEBP) -> `processImageReceipt` (7-stage Tesseract OCR pipeline)
 */

import { processImageReceipt } from "@/ocr/ocrPipeline";
import { processPdfReceipt } from "@/processing/pdfProcessor";
import type { OCRResult, PreprocessMode, ScanProgressEvent } from "@/types/recipio";
import { validateReceiptFile } from "@/utils/validation";

export interface ProcessDocumentOptions {
  preprocessMode?: PreprocessMode;
  onProgress?: (event: ScanProgressEvent) => void;
}

export async function processReceiptDocument(
  file: File,
  options: ProcessDocumentOptions = {}
): Promise<OCRResult> {
  const validation = await validateReceiptFile(file);
  if (!validation.valid) {
    throw new Error(validation.errorMessage ?? `Invalid receipt file: "${file.name}"`);
  }

  if (validation.isPdf) {
    return processPdfReceipt(file, options);
  }

  return processImageReceipt(file, options);
}
