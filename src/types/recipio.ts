export type PurchaseCategory =
  | "Electronics"
  | "Appliances"
  | "Furniture"
  | "Accessories"
  | "Software"
  | "Others";

export type WarrantyStatus = "active" | "expiring_soon" | "expired" | "none";

export type ReturnStatus = "open" | "closing_soon" | "closed" | "none";

export type ReceiptFileType = "pdf" | "jpg" | "jpeg" | "png" | "webp";

export interface ExtractedLineItem {
  name: string;
  quantity?: number | null;
  unitPrice?: number | null;
  totalPrice?: number | null;
}

export interface Purchase {
  id: string;
  productName: string;
  vendor: string;
  invoiceNumber: string;
  purchaseDate: string; // YYYY-MM-DD (empty if unknown)
  amount: number; // Stored in INR base unit when converted, or face value with currency
  currency?: CurrencyCode; // Original receipt currency detected or chosen
  originalAmount?: number; // Exact amount printed on receipt
  category: PurchaseCategory;
  warrantyDurationMonths: number;
  warrantyStartDate: string; // YYYY-MM-DD
  warrantyExpiryDate: string; // YYYY-MM-DD, empty if no warranty
  returnPeriodDays?: number | null; // Explicitly entered or extracted return period
  returnDeadline: string; // YYYY-MM-DD, empty if non-returnable / unknown
  receiptFileName: string;
  receiptFileType: ReceiptFileType;
  receiptFileSize: string;
  receiptMimeType?: string;
  receiptPreviewDataUrl?: string;
  receiptImagePath?: string; // Private Supabase Storage object path
  hasStoredFile?: boolean; // True when original file is saved in Storage / local blob
  paymentMethod?: string;
  subtotal?: number | null;
  taxAmount?: number | null;
  discountAmount?: number | null;
  ocrData?: Record<string, unknown> | null;
  warrantyId?: string;
  returnPolicyId?: string;
  categoryId?: string | null;
  lineItems?: ExtractedLineItem[];
  rawOcrText?: string;
  notes?: string;
  ocrExtracted?: boolean;
  extractionSource?: "ocr" | "pdf_text" | "pdf_ocr" | "manual";
  warrantyProvider?: string;
  createdAt: string;
  updatedAt?: string;
}

export type NotificationCategory = "warranty" | "returns" | "system";

export type ReminderStatus = "upcoming" | "overdue" | "completed" | "dismissed";

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  category: NotificationCategory;
  read: boolean;
  relatedPurchaseId?: string;
  relatedProductName?: string;
  actionType?: "view" | "retry";
  urgent?: boolean;
  /** Optional fields set on automatically generated warranty/return reminders */
  reminderId?: string;
  reminderStatus?: ReminderStatus;
  dueDate?: string; // YYYY-MM-DD
  isAutoReminder?: boolean;
}

export interface ReminderRecord {
  /** Deterministic key or Supabase UUID */
  id: string;
  /** Deterministic dedupe key: `${category}:${purchaseId}:${milestoneKey}:${dueDate}` */
  dedupeKey?: string;
  purchaseId: string;
  warrantyId?: string | null;
  returnPolicyId?: string | null;
  productName: string;
  category: "warranty" | "returns";
  milestoneKey: string; // e.g., "30d", "7d", "3d", "1d", "0d", "overdue", "custom"
  dueDate: string; // Target warranty expiry or return deadline (YYYY-MM-DD)
  triggerDate: string; // When the reminder fires (YYYY-MM-DD)
  daysRemaining: number; // Negative when overdue
  status: ReminderStatus;
  title: string;
  description: string;
  urgent: boolean;
  browserNotifiedAt?: string;
  completedAt?: string;
  dismissedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderSchedule {
  days30: boolean;
  days7: boolean;
  days3: boolean;
  days1: boolean;
  customDate: string;
}

export type ThemeMode = "light" | "dark" | "system";
export type DateFormatOption = "DD MMM YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD";
export type CurrencyCode = "INR" | "USD" | "EUR" | "GBP";

export interface UserProfile {
  fullName: string;
  email: string;
  avatarUrl?: string;
}

export interface NotificationPreferences {
  emailNotifications: boolean;
  warrantyReminders: boolean;
  returnAlerts: boolean;
  browserNotifications?: boolean;
}

export interface AppPreferences {
  theme: ThemeMode;
  dateFormat: DateFormatOption;
  currency: CurrencyCode;
  notifications: NotificationPreferences;
  reminderSchedule: ReminderSchedule;
}

export interface CategoryRecord {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface AuthState {
  isAuthenticated: boolean;
  keepSignedIn: boolean;
}

export type PreprocessMode = "auto" | "original" | "enhanced" | "high_contrast";

export interface ImageQualityMetrics {
  width: number;
  height: number;
  meanBrightness: number; // 0-255
  contrastStdDev: number; // 0-128
  sharpnessScore: number; // Laplacian variance proxy (higher = sharper)
  skewAngleDeg: number; // Estimated deskew angle applied or detected
  isLowLight: boolean;
  isLowContrast: boolean;
  isBlurry: boolean;
  isOversized: boolean;
}

export interface FieldConfidenceMap {
  merchantName: number;
  purchaseDate: number;
  totalAmount: number;
  currency: number;
  invoiceNumber: number;
  items: number;
  warrantyDuration: number;
  returnPeriod: number;
}

export interface WarrantyPhraseMatch {
  durationMonths: number | null;
  durationYears: number | null;
  durationDays: number | null;
  explicitExpiryDate: string | null;
  provider: string | null;
  matchedText: string;
}

export interface ReturnPolicyMatch {
  periodDays: number | null;
  explicitDeadline: string | null;
  nonReturnable: boolean;
  matchedText: string;
}

/**
 * Core structured output from the Regex & parsing pipeline.
 * Missing fields are strictly `null` so we never fabricate receipt information.
 */
export interface ExtractedReceiptData {
  merchantName: string | null;
  purchaseDate: string | null; // YYYY-MM-DD
  totalAmount: number | null;
  subtotalAmount: number | null;
  taxAmount: number | null;
  discountAmount: number | null;
  currency: CurrencyCode | null;
  invoiceNumber: string | null;
  items: ExtractedLineItem[];
  warrantyDuration: WarrantyPhraseMatch | null;
  returnPeriod: ReturnPolicyMatch | null;
  suggestedCategory: PurchaseCategory | null;
  confidence: FieldConfidenceMap;
  rawText: string;
  cleanedText: string;
  warnings: string[];
}

export interface ProcessedPageResult {
  pageNumber: number;
  source: "pdf_text" | "ocr";
  text: string;
  cleanedText: string;
  confidence: number; // 0-100
  previewDataUrl?: string;
  usedPreprocessMode?: PreprocessMode | "none";
}

export interface ScanProgressEvent {
  stage:
    | "acquiring"
    | "validating"
    | "preprocessing"
    | "pdf_extracting"
    | "pdf_rendering"
    | "ocr_initializing"
    | "ocr_recognizing"
    | "post_processing"
    | "parsing"
    | "complete"
    | "error";
  progress: number; // 0-100
  message: string;
  page?: number;
  totalPages?: number;
}

export interface ExtractedFieldConfidence {
  productName: number;
  vendor: number;
  invoiceNumber: number;
  purchaseDate: number;
  amount: number;
}

/**
 * Unified result returned by the document processing pipeline to SmartScannerPage.
 * Keeps backward compatibility with existing form fields while exposing rich OCR metadata.
 */
export interface OCRResult {
  fileName: string;
  fileSize: string;
  fileType: ReceiptFileType;
  mimeType: string;
  sourceFile?: File;
  extractionSource: "ocr" | "pdf_text" | "pdf_ocr";
  previewUrl?: string;
  previewDataUrl?: string;
  pagePreviews: string[]; // Per-page rendered preview URLs for PDFs/images
  pageCount: number;
  pages: ProcessedPageResult[];
  rawText: string;
  cleanedText: string;
  overallConfidence: number; // 0-100
  preprocessModeUsed: PreprocessMode | "none";
  qualityMetrics?: ImageQualityMetrics;
  warnings: string[];
  extracted: ExtractedReceiptData;
  fields: {
    productName: string;
    vendor: string;
    invoiceNumber: string;
    purchaseDate: string;
    amount: string;
    currency: CurrencyCode;
    category: PurchaseCategory;
    warrantyDurationMonths: number;
    warrantyStartDate: string;
    warrantyExpiryDate: string;
    returnPeriodDays: number | null;
    returnDeadline: string;
    warrantyProvider?: string;
    notes?: string;
  };
  confidence: ExtractedFieldConfidence;
}

export type BrowserPermissionState = "granted" | "denied" | "default" | "unsupported";
