/**
 * Backwards-compatible OCR service bridge.
 *
 * Replaces the previous template-simulation mock with the real
 * Tesseract.js + PDF.js + Regex extraction pipeline.
 */

export { processReceiptDocument } from "@/ocr/documentProcessor";
export { tesseractWorkerManager } from "@/ocr/tesseractWorker";
export { parseReceiptText, cleanOcrText } from "@/extraction/receiptParser";

import type { ReceiptFileType } from "@/types/recipio";
import { detectReceiptFileType, formatBytes } from "@/utils/validation";

export function readFileAsDataUrl(file: File, maxBytes = 1_500_000): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (file.size > maxBytes) {
      resolve(undefined);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export function formatFileSize(bytes: number): string {
  return formatBytes(bytes);
}

export function getFileExtensionType(fileName: string): ReceiptFileType {
  return detectReceiptFileType(fileName) ?? "jpg";
}
