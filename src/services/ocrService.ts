import type { OCRResult, PurchaseCategory } from "@/types/recipio";

const SAMPLE_TEMPLATES: Array<{
  id: string;
  label: string;
  sampleFileName: string;
  keywords: string[];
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
  warrantyProvider: string;
  notes: string;
}> = [
  {
    id: "apple",
    label: "Apple MacBook Invoice",
    sampleFileName: "Apple_MacBook_Invoice.pdf",
    keywords: ["apple", "mac", "iphone", "ipad"],
    productName: "MacBook Air M3 (13-inch, 16GB)",
    vendor: "Apple Store India",
    invoiceNumber: "INV-2026-0842",
    purchaseDate: "2026-10-14",
    amount: "114900",
    category: "Electronics",
    warrantyDurationMonths: 12,
    warrantyStartDate: "2026-10-14",
    warrantyExpiryDate: "2027-10-14",
    returnDeadline: "2026-10-28",
    warrantyProvider: "AppleCare 1-Year Standard",
    notes: "16GB Unified Memory • 512GB SSD",
  },
  {
    id: "sony",
    label: "Croma Sony Headphones",
    sampleFileName: "Sony_Croma_Receipt.pdf",
    keywords: ["sony", "headphone", "croma", "audio"],
    productName: "Sony WH-1000XM5 Wireless Headphones",
    vendor: "Croma Electronics",
    invoiceNumber: "CRM-2026-5518",
    purchaseDate: "2026-12-01",
    amount: "26990",
    category: "Electronics",
    warrantyDurationMonths: 12,
    warrantyStartDate: "2026-12-01",
    warrantyExpiryDate: "2027-12-01",
    returnDeadline: "2026-12-08",
    warrantyProvider: "Sony India Official Warranty",
    notes: "Midnight Black • Store pickup",
  },
  {
    id: "dyson",
    label: "Dyson Airwrap Receipt",
    sampleFileName: "Dyson_Airwrap_Invoice.pdf",
    keywords: ["dyson", "vacuum", "appliance", "airwrap"],
    productName: "Dyson Airwrap Multi-Styler Complete",
    vendor: "Dyson Official",
    invoiceNumber: "DYS-2026-8840",
    purchaseDate: "2026-11-20",
    amount: "45900",
    category: "Appliances",
    warrantyDurationMonths: 24,
    warrantyStartDate: "2026-11-20",
    warrantyExpiryDate: "2028-11-20",
    returnDeadline: "2026-12-04",
    warrantyProvider: "Dyson 2-Year Comprehensive",
    notes: "Prussian Blue / Rich Copper",
  },
  {
    id: "steelcase",
    label: "Steelcase Chair Invoice",
    sampleFileName: "Steelcase_Chair_Invoice.pdf",
    keywords: ["chair", "desk", "ikea", "furniture", "steelcase"],
    productName: "Steelcase Series 2 Ergonomic Chair",
    vendor: "Steelcase India",
    invoiceNumber: "STC-2026-3091",
    purchaseDate: "2026-11-15",
    amount: "39500",
    category: "Furniture",
    warrantyDurationMonths: 36,
    warrantyStartDate: "2026-11-15",
    warrantyExpiryDate: "2029-11-15",
    returnDeadline: "2026-11-30",
    warrantyProvider: "Steelcase 3-Year Studio Warranty",
    notes: "Air Back • 4D Adjustable Arms",
  },
];

export const SAMPLE_RECEIPTS = SAMPLE_TEMPLATES.map((t) => ({
  id: t.id,
  label: t.label,
  fileName: t.sampleFileName,
}));

export const DEFAULT_OCR_RESULT: OCRResult = {
  fileName: "Apple_MacBook_Invoice.pdf",
  fileSize: "1.4 MB",
  fileType: "pdf",
  pageCount: 2,
  fields: {
    productName: "MacBook Air M3 (13-inch, 16GB)",
    vendor: "Apple Store India",
    invoiceNumber: "INV-2026-0842",
    purchaseDate: "2026-10-14",
    amount: "114900",
    category: "Electronics",
    warrantyDurationMonths: 12,
    warrantyStartDate: "2026-10-14",
    warrantyExpiryDate: "2027-10-14",
    returnDeadline: "2026-10-28",
    warrantyProvider: "AppleCare 1-Year Standard",
    notes: "16GB Unified Memory • 512GB SSD",
  },
  confidence: {
    productName: 99,
    vendor: 98,
    invoiceNumber: 97,
    purchaseDate: 99,
    amount: 99,
  },
};

export function readFileAsDataUrl(file: File, maxBytes = 1_200_000): Promise<string | undefined> {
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
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileExtensionType(fileName: string): "pdf" | "jpg" | "png" {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".png")) return "png";
  return "jpg";
}

export async function simulateOcrExtraction(
  file: File,
  onProgress: (progress: number) => void
): Promise<OCRResult> {
  const steps = [18, 42, 68, 88, 100];
  for (const pct of steps) {
    await new Promise((resolve) => setTimeout(resolve, 180));
    onProgress(pct);
  }

  const lower = file.name.toLowerCase();
  const matched =
    SAMPLE_TEMPLATES.find((tpl) => tpl.keywords.some((kw) => lower.includes(kw))) ?? SAMPLE_TEMPLATES[0];

  const fileType = getFileExtensionType(file.name);
  const previewUrl = fileType !== "pdf" ? URL.createObjectURL(file) : undefined;
  const previewDataUrl = fileType !== "pdf" ? await readFileAsDataUrl(file) : undefined;

  return {
    fileName: file.name,
    fileSize: formatFileSize(file.size),
    fileType,
    previewUrl,
    previewDataUrl,
    pageCount: fileType === "pdf" ? 2 : 1,
    fields: {
      productName: matched.productName,
      vendor: matched.vendor,
      invoiceNumber: matched.invoiceNumber,
      purchaseDate: matched.purchaseDate,
      amount: matched.amount,
      category: matched.category,
      warrantyDurationMonths: matched.warrantyDurationMonths,
      warrantyStartDate: matched.warrantyStartDate,
      warrantyExpiryDate: matched.warrantyExpiryDate,
      returnDeadline: matched.returnDeadline,
      warrantyProvider: matched.warrantyProvider,
      notes: matched.notes,
    },
    confidence: {
      productName: 99,
      vendor: 98,
      invoiceNumber: 97,
      purchaseDate: 99,
      amount: 99,
    },
  };
}
