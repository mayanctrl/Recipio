/**
 * Modular Regex pattern library for Recipio receipt parsing.
 *
 * Design principle:
 * Receipts vary widely across regions, thermal printers, e-commerce invoices,
 * and GST tax bills. Patterns are organized by domain so new store layouts or
 * locale rules can be added in one place without touching the parser flow.
 */

import type { CurrencyCode, PurchaseCategory } from "@/types/recipio";

export interface CurrencyPatternRule {
  code: CurrencyCode;
  patterns: RegExp[];
  priority: number;
}

/** Currency symbol & code matchers ordered from most specific to generic. */
export const CURRENCY_RULES: CurrencyPatternRule[] = [
  {
    code: "INR",
    priority: 10,
    patterns: [
      /₹/,
      /\bINR\b/i,
      /\bRs\.?(?=\s*\d)/i,
      /\bRupees?\b/i,
    ],
  },
  {
    code: "GBP",
    priority: 9,
    patterns: [
      /£/,
      /\bGBP\b/i,
      /\bPounds?\b/i,
    ],
  },
  {
    code: "EUR",
    priority: 9,
    patterns: [
      /€/,
      /\bEUR\b/i,
      /\bEuros?\b/i,
    ],
  },
  {
    code: "USD",
    priority: 8,
    patterns: [
      /\bUSD\b/i,
      /US\$/,
      /\$(?=\s*\d)/,
      /\bDollars?\b/i,
    ],
  },
];

/** Month name lookup supporting full, abbreviated, and common OCR variants. */
export const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/** Contextual cues boosting or suppressing a date candidate. */
export const DATE_LABEL_POSITIVE_RE =
  /\b(?:invoice\s*date|bill\s*date|order\s*date|purchase\s*date|date\s*of\s*(?:purchase|issue|sale|invoice|supply)|dated|txn\s*date|receipt\s*date|date)\b/i;

export const DATE_LABEL_NEGATIVE_RE =
  /\b(?:due\s*date|expiry|expires|valid\s*(?:until|thru|through|upto|up\s*to)|warranty\s*(?:end|expiry|until)|return\s*(?:by|before|until|deadline)|deliver(?:y|ed)\s*(?:by|date)|dob|birth|mfg|manufactured)\b/i;

/**
 * Date regexes cover:
 * - ISO: 2026-12-15, 2026/12/15
 * - Numeric DMY / MDY: 15/12/2026, 15-12-26, 12.15.2026
 * - Day-Month-Year text: 15 Dec 2026, 15th December, 2026, 15-Dec-26
 * - Month-Day-Year text: Dec 15, 2026, December 15th 2026
 */
export const DATE_PATTERNS = {
  iso: /\b((?:19|20)\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})\b/g,
  numericDmyOrMdy: /\b(\d{1,2})[/\-.](\d{1,2})[/\-.]((?:19|20)\d{2}|\d{2})\b/g,
  dayMonthYear:
    /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s\-/.,]+((?:19|20)\d{2}|\d{2})\b/gi,
  monthDayYear:
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s\-/.,]+(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]+((?:19|20)\d{2}|\d{2})\b/gi,
};

/** Invoice / Receipt / Order / Bill identifier matchers. */
export const INVOICE_PATTERNS: RegExp[] = [
  /\b(?:tax\s*)?invoice\s*(?:no|number|num|id|#)\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,28})\b/i,
  /\breceipt\s*(?:no|number|num|id|#)\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,28})\b/i,
  /\border\s*(?:no|number|num|id|#)\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,28})\b/i,
  /\bbill\s*(?:no|number|num|id|#)\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,28})\b/i,
  /\b(?:inv|rcpt|txn|ref)[\s.]*(?:no|id|#)?\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,28})\b/i,
  /\b((?:INV|CRM|AMZ|FLK|DYS|STC|UNI|RD|TCQ|MCK|FLS|POS)[\-/][A-Z0-9\-/]{3,22})\b/i,
];

/** Tokens that frequently follow "Invoice No." in headers when no real number is present. */
export const INVOICE_STOPWORDS = new Set([
  "date",
  "dated",
  "number",
  "amount",
  "total",
  "copy",
  "original",
  "details",
  "summary",
  "issued",
  "value",
  "cash",
  "credit",
  "gstin",
  "invoice",
  "receipt",
  "bill",
]);

/** Monetary amount token matcher (supports INR lakh grouping 1,14,900.00 & Western 114,900.00). */
export const MONEY_TOKEN_RE =
  /(?:(?:₹|Rs\.?|INR|USD|EUR|GBP|\$|€|£)\s*)?(\d{1,3}(?:[.,]\d{2,3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi;

/** Line classification patterns to keep Total distinct from Subtotal, Tax, Discount, Change, etc. */
export const TOTAL_LINE_RULES = {
  grandTotal:
    /\b(?:grand\s*total|total\s*amount\s*payable|net\s*amount\s*payable|amount\s*payable|total\s*payable|net\s*payable|invoice\s*total|order\s*total|total\s*paid|amount\s*paid|final\s*total|total\s*due|balance\s*due|net\s*total|bill\s*total|total\s*\(\s*incl(?:\.|usive)?\s*(?:of\s*)?(?:all\s*)?tax(?:es)?\s*\))\b/i,
  plainTotal: /^(?:[^a-z]*total(?:\s*[:\-])?|\s*amount\s*[:\-])/i,
  subtotal:
    /\b(?:sub[\s\-]?total|gross\s*total|taxable\s*(?:amount|value)|net\s*before\s*tax|items?\s*total|merchandise\s*total|before\s*tax)\b/i,
  tax: /\b(?:c\.?g\.?s\.?t|s\.?g\.?s\.?t|i\.?g\.?s\.?t|u\.?t\.?g\.?s\.?t|g\.?s\.?t|v\.?a\.?t|sales?\s*tax|tax\s*(?:amount|total|@)|service\s*charge|cess)\b/i,
  discount: /\b(?:discount|savings?|saved|promo|coupon|cashback|rebate|offer|less\s*:)\b/i,
  shipping: /\b(?:shipping|delivery|freight|handling|convenience\s*fee|packaging)\b/i,
  paymentTender:
    /\b(?:cash\s*(?:tendered|received|given)|tendered|change\s*(?:due|returned|back)?|balance\s*cash|round(?:ing|\s*off))\b/i,
  itemCount: /\b(?:total\s*(?:qty|quantity|items?|units?|nos\.?|pieces?)|qty\s*:)\b/i,
  nonMonetaryHeader:
    /\b(?:gstin|pan\s*no|cin\s*no|hsn|sac|phone|tel|mob(?:ile)?|fax|pin(?:code)?|zip|order\s*id|invoice\s*(?:no|#)|card\s*ending|upi|utr|rrn|auth\s*code|serial)\b/i,
};

/** Warranty duration & expiry regexes. */
export const WARRANTY_PATTERNS = {
  // e.g. "2 year warranty", "12-month limited warranty", "24 months manufacturer warranty"
  durationBeforeKeyword:
    /\b(\d{1,3})\s*[\-]?\s*(year|yr|month|mo|day)s?\s+(?:limited\s+|standard\s+|comprehensive\s+|extended\s+|official\s+|manufacturer'?s?\s+|brand\s+|onsite\s+|on-site\s+|international\s+|carry[\-\s]?in\s+){0,3}(?:warranty|guarantee|coverage|protection)\b/i,
  // e.g. "warranty: 12 months", "warranty period - 2 years", "warranty of 1 yr"
  keywordBeforeDuration:
    /\b(?:warranty|guarantee)(?:\s*(?:period|duration|term|coverage|valid(?:ity)?))?\s*(?:of|:|\-|is|for)?\s*(\d{1,3})\s*[\-]?\s*(year|yr|month|mo|day)s?\b/i,
  // e.g. "warranty valid until 2027-12-15" or "warranty expires on 15 Dec 2027"
  explicitExpiryLine:
    /\b(?:warranty|guarantee)\s*(?:valid\s*(?:until|till|thru|through|up\s*to)|expires?\s*(?:on)?|expiry(?:\s*date)?|ends?\s*(?:on)?)\s*[:\-]?\s*(.+)/i,
  // e.g. "AppleCare 1-Year", "Samsung Onsite Care"
  providerLine:
    /\b(?:warranty\s*provider|coverage\s*by|service\s*plan|applecare\+?)\s*[:\-]?\s*([A-Za-z0-9&.,'()\-\s]{2,50})/i,
  // Generic no-warranty marker
  noWarranty: /\b(?:no\s+warranty|without\s+warranty|sold\s+as[\-\s]?is)\b/i,
};

/** Return-policy & return-deadline regexes. */
export const RETURN_PATTERNS = {
  nonReturnable: /\b(?:non[\-\s]?returnable|no\s+returns?|final\s+sale|returns?\s+not\s+(?:accepted|eligible|allowed))\b/i,
  // e.g. "30-day return policy", "7 days return window", "14-day money back"
  durationBeforeKeyword:
    /\b(\d{1,3})\s*[\-]?\s*(day)s?\s+(?:easy\s+|free\s+|store\s+|hassle[\-\s]?free\s+)?(?:return|refund|exchange|replacement|money[\-\s]?back)(?:\s*(?:policy|window|period|guarantee))?\b/i,
  // e.g. "returnable within 14 days", "return window: 7 days", "exchange within 30 days"
  keywordBeforeDuration:
    /\b(?:return(?:able)?|refund(?:able)?|exchange(?:able)?|replacement)\s*(?:within|window|period|policy|for|up\s*to|:|\-)\s*(\d{1,3})\s*[\-]?\s*(day)s?\b/i,
  // e.g. "return by 28 Dec 2026", "return deadline: 2026-12-28"
  explicitDeadlineLine:
    /\b(?:return|exchange|refund)\s*(?:by|before|until|till|deadline|valid\s*(?:until|till|thru|through)|window\s*(?:ends?|closes?))\s*[:\-]?\s*(.+)/i,
};

/** Lines that should NOT be treated as merchant/store name. */
export const MERCHANT_SKIP_RE =
  /^(?:tax\s*invoice|retail\s*invoice|cash\s*memo|invoice|receipt|bill|original\s*for\s*recipient|duplicate\s*for|customer\s*copy|page\s*\d+|welcome|thank\s*you|gstin|pan|cin|tel|phone|mobile|email|www\.|http|date|time|order|sold\s*by|bill\s*to|ship\s*to|billed\s*to|shipping\s*address|billing\s*address|address|qty|item|description|amount|subtotal|total)\b/i;

/** Patterns marking the start/end of purchased line-item tables. */
export const ITEM_HEADER_RE =
  /\b(?:item|product|description|particulars|article|sku)\b.*\b(?:qty|quantity|rate|price|amount|total)\b/i;

export const ITEM_SECTION_END_RE =
  /^(?:sub[\s\-]?total|grand\s*total|total|net\s*(?:amount|payable|total)|amount\s*payable|tax\s*summary|c\.?g\.?s\.?t|s\.?g\.?s\.?t|i\.?g\.?s\.?t|g\.?s\.?t|vat|discount|thank\s*you|terms|payment\s*(?:mode|method|details)|amount\s*in\s*words|authorized\s*signatory|customer\s*copy|return\s*policy|warranty)/i;

/** Known vendor names boost merchant detection accuracy on noisy thermal prints. */
export const KNOWN_MERCHANT_HINTS: Array<{ match: RegExp; canonical?: string; category?: PurchaseCategory }> = [
  { match: /\bapple\s*(?:store|retail|india|inc)?\b/i, category: "Electronics" },
  { match: /\bamazon(?:\.in|\.com|\s+india|\s+pay|\s+seller)?\b/i, category: "Electronics" },
  { match: /\bflipkart\b/i, category: "Electronics" },
  { match: /\bcroma\b/i, category: "Electronics" },
  { match: /\breliance\s*digital\b/i, category: "Electronics" },
  { match: /\bvijay\s*sales\b/i, category: "Electronics" },
  { match: /\bdyson\b/i, category: "Appliances" },
  { match: /\bikea\b/i, category: "Furniture" },
  { match: /\bsteelcase\b/i, category: "Furniture" },
  { match: /\bfeatherlite\b/i, category: "Furniture" },
  { match: /\bbest\s*buy\b/i, category: "Electronics" },
  { match: /\btarget\b/i },
  { match: /\bwalmart\b/i },
  { match: /\bcostco\b/i },
  { match: /\bdecathlon\b/i, category: "Others" },
  { match: /\bnykaa\b/i, category: "Others" },
  { match: /\bmyntra\b/i, category: "Others" },
  { match: /\bimagine\s*store\b/i, category: "Electronics" },
  { match: /\bunicorn\b/i, category: "Electronics" },
  { match: /\bmeckeys\b/i, category: "Accessories" },
];

/** Keyword hints used ONLY to suggest a UI category (not fabricated purchase facts). */
export const CATEGORY_KEYWORDS: Array<{ category: PurchaseCategory; pattern: RegExp }> = [
  {
    category: "Electronics",
    pattern:
      /\b(?:macbook|laptop|iphone|ipad|tablet|smartphone|phone|pixel|samsung|galaxy|monitor|display|tv|television|headphone|earphone|earbud|airpods|speaker|camera|console|playstation|xbox|printer|router|ssd|gpu|cpu|kindle|smartwatch)\b/i,
  },
  {
    category: "Appliances",
    pattern:
      /\b(?:microwave|refrigerator|fridge|washing\s*machine|dryer|dishwasher|vacuum|dyson|airwrap|purifier|ac|air\s*conditioner|geyser|mixer|grinder|blender|toaster|kettle|coffee|nespresso|oven|induction|iron|heater|cooler|fan)\b/i,
  },
  {
    category: "Furniture",
    pattern:
      /\b(?:chair|desk|table|sofa|couch|bed|mattress|wardrobe|bookshelf|shelf|cabinet|stool|dresser|ottoman|ergonomic|ikea|steelcase|featherlite)\b/i,
  },
  {
    category: "Accessories",
    pattern:
      /\b(?:keyboard|mouse|folio|case|cover|sleeve|charger|adapter|cable|hub|dock|stand|stylus|pencil|screen\s*guard|power\s*bank|strap|bag|backpack)\b/i,
  },
  {
    category: "Software",
    pattern:
      /\b(?:license|subscription|software|saas|antivirus|office\s*365|microsoft\s*365|adobe|creative\s*cloud|domain|hosting|app\s*store|cloud\s*storage|annual\s*plan)\b/i,
  },
];
