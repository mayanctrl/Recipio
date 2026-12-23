/**
 * Reusable validation helpers for uploaded receipt files, MIME types,
 * magic-byte signatures, amounts, and OCR pipeline safety guards.
 */

import type { ReceiptFileType } from "@/types/recipio";

export const MAX_RECEIPT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_IMAGE_MEGAPIXELS = 40; // Guard against canvas OOM on huge photos
export const MAX_PDF_PAGES_FOR_OCR = 10; // Prevent browser tab lockup on giant PDFs
export const MAX_PDF_PAGES_FOR_TEXT = 50;

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export const SUPPORTED_PDF_MIME_TYPES = new Set(["application/pdf"]);

export const SUPPORTED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".pdf"] as const;

export interface FileValidationResult {
  valid: boolean;
  fileType?: ReceiptFileType;
  isPdf?: boolean;
  mimeType?: string;
  errorCode?: "empty" | "too_large" | "unsupported_type" | "signature_mismatch" | "read_error";
  errorMessage?: string;
}

/** Formats bytes cleanly for UI display. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Infers normalized file type from filename extension and MIME type. */
export function detectReceiptFileType(fileName: string, mimeType = ""): ReceiptFileType | null {
  const lower = fileName.toLowerCase().trim();
  const mime = mimeType.toLowerCase().trim();

  if (lower.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (lower.endsWith(".png") || mime === "image/png") return "png";
  if (lower.endsWith(".webp") || mime === "image/webp") return "webp";
  if (lower.endsWith(".jpeg") || mime === "image/jpeg" || mime === "image/jpg") {
    return lower.endsWith(".jpg") ? "jpg" : "jpeg";
  }
  if (lower.endsWith(".jpg")) return "jpg";

  return null;
}

/**
 * Checks leading magic bytes so renamed/corrupted files (e.g., `.txt` renamed to `.jpg`
 * or truncated `.pdf`) fail gracefully before reaching Tesseract or PDF.js.
 */
export function verifyFileMagicBytes(bytes: Uint8Array, expectedType: ReceiptFileType): boolean {
  if (bytes.length < 4) return false;

  if (expectedType === "pdf") {
    // "%PDF" (0x25 0x50 0x44 0x46) — allow leading whitespace per PDF spec (first 1024 bytes)
    const limit = Math.min(bytes.length - 4, 1024);
    for (let i = 0; i <= limit; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) {
        return true;
      }
    }
    return false;
  }

  if (expectedType === "png") {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }

  if (expectedType === "jpg" || expectedType === "jpeg") {
    // JPEG: FF D8 FF
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (expectedType === "webp") {
    // WEBP: "RIFF"...."WEBP"
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }

  return false;
}

/** Reads only the first `maxBytes` of a File without loading huge files into RAM. */
async function readHeaderBytes(file: File, maxBytes = 1028): Promise<Uint8Array> {
  const slice = file.slice(0, maxBytes);
  const buffer = await slice.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Full receipt upload validator: checks size, extension/MIME type, and binary signature.
 */
export async function validateReceiptFile(
  file: File,
  maxBytes: number = MAX_RECEIPT_FILE_BYTES
): Promise<FileValidationResult> {
  if (!file || file.size === 0) {
    return {
      valid: false,
      errorCode: "empty",
      errorMessage: `"${file?.name || "File"}" is empty (0 bytes). Please upload a valid receipt.`,
    };
  }

  if (file.size > maxBytes) {
    return {
      valid: false,
      errorCode: "too_large",
      errorMessage: `"${file.name}" (${formatBytes(file.size)}) exceeds the ${formatBytes(maxBytes)} limit.`,
    };
  }

  const fileType = detectReceiptFileType(file.name, file.type);
  if (!fileType) {
    return {
      valid: false,
      errorCode: "unsupported_type",
      errorMessage: `Unsupported format for "${file.name}". Allowed: JPG, JPEG, PNG, WEBP, and PDF.`,
    };
  }

  // If browser supplied a non-empty MIME type, ensure it matches our allowlist
  if (file.type) {
    const mime = file.type.toLowerCase();
    const mimeAllowed =
      SUPPORTED_IMAGE_MIME_TYPES.has(mime) ||
      SUPPORTED_PDF_MIME_TYPES.has(mime) ||
      mime === "application/octet-stream";
    if (!mimeAllowed) {
      return {
        valid: false,
        errorCode: "unsupported_type",
        errorMessage: `Unsupported MIME type (${file.type}) for "${file.name}".`,
      };
    }
  }

  try {
    const header = await readHeaderBytes(file);
    if (!verifyFileMagicBytes(header, fileType)) {
      return {
        valid: false,
        errorCode: "signature_mismatch",
        errorMessage: `"${file.name}" appears corrupted or does not match the ${fileType.toUpperCase()} format.`,
      };
    }
  } catch {
    return {
      valid: false,
      errorCode: "read_error",
      errorMessage: `Could not read "${file.name}". The file may be inaccessible or corrupted.`,
    };
  }

  const normalizedMime =
    file.type ||
    (fileType === "pdf"
      ? "application/pdf"
      : fileType === "png"
      ? "image/png"
      : fileType === "webp"
      ? "image/webp"
      : "image/jpeg");

  return {
    valid: true,
    fileType,
    isPdf: fileType === "pdf",
    mimeType: normalizedMime,
  };
}

/** Validates a positive finite monetary amount. */
export function isValidAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1_000_000_000;
}

/** Sanitizes free-text user/OCR numeric input into a rounded positive amount or null. */
export function parseUserAmount(raw: string): number | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^0-9.,-]/g, "").trim();
  if (!cleaned) return null;

  // Handle decimal separators (comma as thousands unless it's the sole trailing 2-digit separator)
  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      // European format: 1.234,56
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      // Standard / Indian format: 1,23,456.78
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (cleaned.includes(",")) {
    // Check if single comma acts as decimal separator (e.g. 49,99)
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100) / 100;
}

/** Formats duration in months neatly (e.g. 12 -> "12 Months", 24 -> "24 Months"). */
export function parseWarrantyMonthsInput(raw: string): number {
  if (!raw || !raw.trim()) return 0;
  const lower = raw.toLowerCase();
  const numMatch = /(\d+(?:\.\d+)?)/.exec(lower);
  if (!numMatch) return 0;
  const value = Number(numMatch[1]);
  if (!Number.isFinite(value) || value < 0) return 0;
  if (/\byear|\byr/.test(lower)) return Math.round(value * 12);
  if (/\bday/.test(lower)) return Math.max(0, Math.round(value / 30));
  return Math.round(value);
}
