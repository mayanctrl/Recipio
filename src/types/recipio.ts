export type PurchaseCategory =
  | "Electronics"
  | "Appliances"
  | "Furniture"
  | "Accessories"
  | "Software"
  | "Others";

export type WarrantyStatus = "active" | "expiring_soon" | "expired" | "none";

export type ReturnStatus = "open" | "closing_soon" | "closed" | "none";

export interface Purchase {
  id: string;
  productName: string;
  vendor: string;
  invoiceNumber: string;
  purchaseDate: string; // YYYY-MM-DD
  amount: number; // Base INR
  category: PurchaseCategory;
  warrantyDurationMonths: number;
  warrantyStartDate: string; // YYYY-MM-DD
  warrantyExpiryDate: string; // YYYY-MM-DD, empty if no warranty
  returnDeadline: string; // YYYY-MM-DD, empty if non-returnable
  receiptFileName: string;
  receiptFileType: "pdf" | "jpg" | "png";
  receiptFileSize: string;
  receiptPreviewDataUrl?: string;
  notes?: string;
  ocrExtracted?: boolean;
  warrantyProvider?: string;
  createdAt: string;
}

export type NotificationCategory = "warranty" | "returns" | "system";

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
}

export interface AppPreferences {
  theme: ThemeMode;
  dateFormat: DateFormatOption;
  currency: CurrencyCode;
  notifications: NotificationPreferences;
  reminderSchedule: ReminderSchedule;
}

export interface AuthState {
  isAuthenticated: boolean;
  keepSignedIn: boolean;
}

export interface ExtractedFieldConfidence {
  productName: number;
  vendor: number;
  invoiceNumber: number;
  purchaseDate: number;
  amount: number;
}

export interface OCRResult {
  fileName: string;
  fileSize: string;
  fileType: "pdf" | "jpg" | "png";
  previewUrl?: string;
  previewDataUrl?: string;
  pageCount: number;
  fields: {
    productName: string;
    vendor: string;
    invoiceNumber: string;
    purchaseDate: string;
    amount: string;
    category: PurchaseCategory;
    warrantyDurationMonths: number;
    warrantyStartDate: string;
    warrantyExpiryDate: string;
    returnDeadline: string;
    warrantyProvider?: string;
    notes?: string;
  };
  confidence: ExtractedFieldConfidence;
}
