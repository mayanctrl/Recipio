/**
 * Information Extraction & Receipt Parsing Pipeline.
 *
 * Stages:
 * 1. Receive cleaned (and raw) OCR/PDF text.
 * 2. Normalize whitespace, unicode symbols, and safe OCR artifacts.
 * 3. Detect candidate values across all receipt fields using modular Regex patterns.
 * 4. Validate every candidate (real calendar dates, finite positive amounts, non-stopword IDs).
 * 5. Resolve conflicts (e.g., Grand Total beats Subtotal/Tax/Discount/Cash Tendered;
 *    cross-check Grand Total against Subtotal + Tax - Discount when available).
 * 6. Return a structured `ExtractedReceiptData` object with strictly `null` for missing values.
 */

import type {
  CurrencyCode,
  ExtractedLineItem,
  ExtractedReceiptData,
  FieldConfidenceMap,
  PurchaseCategory,
  ReturnPolicyMatch,
  WarrantyPhraseMatch,
} from "@/types/recipio";
import { buildValidISODate, getTodayISODate, isValidISODate } from "@/utils/dateUtils";
import {
  CATEGORY_KEYWORDS,
  CURRENCY_RULES,
  DATE_LABEL_NEGATIVE_RE,
  DATE_LABEL_POSITIVE_RE,
  DATE_PATTERNS,
  INVOICE_PATTERNS,
  INVOICE_STOPWORDS,
  ITEM_HEADER_RE,
  ITEM_SECTION_END_RE,
  KNOWN_MERCHANT_HINTS,
  MERCHANT_SKIP_RE,
  MONTH_NAME_MAP,
  MONEY_TOKEN_RE,
  RETURN_PATTERNS,
  TOTAL_LINE_RULES,
  WARRANTY_PATTERNS,
} from "./patterns";

/** Safe text post-processing for OCR output without mutating monetary digits blindly. */
export function cleanOcrText(rawText: string): string {
  if (!rawText) return "";

  return rawText
    .replace(/\r\n?/g, "\n")
    // Normalize common unicode punctuation and non-breaking spaces
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    // Drop control characters except tab/newline
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    // Trim each line first so indented OCR border artifacts are stripped reliably
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^[|~`^_]{1,3}\s+/, "")
        .replace(/\s+[|~`^_]{1,3}$/, "")
        .replace(/[ \t]{2,}/g, " ")
        .trim()
    )
    // Remove runs of 3+ empty lines
    .reduce<string[]>((acc, line) => {
      if (!line && acc[acc.length - 1] === "") return acc;
      acc.push(line);
      return acc;
    }, [])
    .join("\n")
    .trim();
}

/** Normalizes a 2-digit year into a sensible 4-digit year (e.g., 26 -> 2026, 98 -> 1998). */
function expandYear(yearStr: string): number {
  const num = Number(yearStr);
  if (yearStr.length === 4) return num;
  return num >= 70 ? 1900 + num : 2000 + num;
}

/** Parses a monetary numeric string into a positive float, handling Indian & EU grouping. */
function parseMoneyNumber(raw: string): number | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/\s+/g, "");
  if (!/^\d[\d.,]*$/.test(cleaned)) return null;

  // Reject trailing punctuation-only junk
  cleaned = cleaned.replace(/[.,]+$/, "");

  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      // European format: 1.299,50
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      // Standard / Indian format: 1,14,900.00
      cleaned = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      // Decimal comma: 249,50
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      // Thousands grouping: 24,999 or 1,14,900
      cleaned = cleaned.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = cleaned.split(".");
    // e.g. 1.14.900 (OCR dot thousands separators)
    if (parts.length > 2) {
      const last = parts[parts.length - 1];
      if (last.length === 2) {
        cleaned = `${parts.slice(0, -1).join("")}.${last}`;
      } else {
        cleaned = parts.join("");
      }
    }
  }

  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/** Detects all valid numeric amounts appearing on a single line. */
function extractAmountsFromLine(line: string): number[] {
  const results: number[] = [];
  MONEY_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = MONEY_TOKEN_RE.exec(line)) !== null) {
    const token = match[1];
    const startIdx = match.index;
    const endIdx = startIdx + match[0].length;
    const prevChar = startIdx > 0 ? line[startIdx - 1] : " ";
    const nextChar = endIdx < line.length ? line[endIdx] : " ";

    // Ignore percentages like "18%", phone fragments, dates, or embedded alphanumeric IDs
    if (nextChar === "%") continue;
    if (/[A-Za-z]/.test(prevChar) && !/[sR]/i.test(prevChar)) continue;
    if (/[A-Za-z]/.test(nextChar)) continue;
    // Ignore obvious date components like 2026-12-15 or 15/12/2026
    if (prevChar === "/" || nextChar === "/" || prevChar === "-" || nextChar === "-") {
      if (!/[₹$€£]/.test(match[0])) continue;
    }

    const parsed = parseMoneyNumber(token);
    if (parsed === null) continue;

    // Skip tiny integers that are clearly years or phone codes if line has no currency marker
    if (parsed >= 1990 && parsed <= 2035 && Number.isInteger(parsed) && !/[.,₹$€£]|rs|inr|usd|eur|gbp/i.test(match[0])) {
      continue;
    }
    // Skip absurdly huge numbers (likely phone numbers, barcodes, GSTIN/order IDs)
    if (parsed > 50_000_000) continue;

    results.push(parsed);
  }

  return results;
}

/** Detects the dominant currency used across the receipt. */
function extractCurrency(lines: string[]): { currency: CurrencyCode | null; confidence: number } {
  const scores = new Map<CurrencyCode, number>();
  const joined = lines.join("\n");

  for (const rule of CURRENCY_RULES) {
    let hits = 0;
    for (const re of rule.patterns) {
      const globalRe = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
      const matches = joined.match(globalRe);
      if (matches) hits += matches.length;
    }
    if (hits > 0) {
      scores.set(rule.code, (scores.get(rule.code) ?? 0) + hits * rule.priority);
    }
  }

  if (scores.size === 0) return { currency: null, confidence: 0 };

  const ranked = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
  const [bestCode, bestScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? 0;
  const confidence = Math.min(98, secondScore === 0 ? 92 : Math.round((bestScore / (bestScore + secondScore)) * 100));
  return { currency: bestCode, confidence };
}

/** Extracts all valid candidate dates from a single line of text. */
function extractDatesFromText(
  text: string,
  preferDmy: boolean
): Array<{ iso: string; raw: string; formatHint: string }> {
  const candidates: Array<{ iso: string; raw: string; formatHint: string }> = [];
  const seen = new Set<string>();

  const pushIfValid = (iso: string | null, raw: string, formatHint: string) => {
    if (iso && !seen.has(`${iso}:${raw}`)) {
      seen.add(`${iso}:${raw}`);
      candidates.push({ iso, raw, formatHint });
    }
  };

  // 1. ISO YYYY-MM-DD / YYYY/MM/DD
  DATE_PATTERNS.iso.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DATE_PATTERNS.iso.exec(text)) !== null) {
    const iso = buildValidISODate(Number(m[1]), Number(m[2]), Number(m[3]));
    pushIfValid(iso, m[0], "iso");
  }

  // 2. Day Month Year (15 Dec 2026, 15th December 2026)
  DATE_PATTERNS.dayMonthYear.lastIndex = 0;
  while ((m = DATE_PATTERNS.dayMonthYear.exec(text)) !== null) {
    const month = MONTH_NAME_MAP[m[2].toLowerCase()];
    if (!month) continue;
    const iso = buildValidISODate(expandYear(m[3]), month, Number(m[1]));
    pushIfValid(iso, m[0], "dmy_text");
  }

  // 3. Month Day Year (Dec 15, 2026)
  DATE_PATTERNS.monthDayYear.lastIndex = 0;
  while ((m = DATE_PATTERNS.monthDayYear.exec(text)) !== null) {
    const month = MONTH_NAME_MAP[m[1].toLowerCase()];
    if (!month) continue;
    const iso = buildValidISODate(expandYear(m[3]), month, Number(m[2]));
    pushIfValid(iso, m[0], "mdy_text");
  }

  // 4. Numeric DD/MM/YYYY or MM/DD/YYYY
  DATE_PATTERNS.numericDmyOrMdy.lastIndex = 0;
  while ((m = DATE_PATTERNS.numericDmyOrMdy.exec(text)) !== null) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    const year = expandYear(m[3]);
    // Skip if already matched as part of ISO date
    if (p1 > 31 && p2 <= 12) continue;

    let iso: string | null = null;
    if (p1 > 12 && p2 <= 12) {
      iso = buildValidISODate(year, p2, p1); // Unambiguously DMY
    } else if (p2 > 12 && p1 <= 12) {
      iso = buildValidISODate(year, p1, p2); // Unambiguously MDY
    } else if (p1 <= 12 && p2 <= 12) {
      iso = preferDmy
        ? buildValidISODate(year, p2, p1)
        : buildValidISODate(year, p1, p2);
    }
    pushIfValid(iso, m[0], "numeric");
  }

  return candidates;
}

/** Selects the best purchase date candidate across all lines, ignoring expiry/return dates. */
function extractPurchaseDate(
  lines: string[],
  preferDmy: boolean,
  warnings: string[]
): { date: string | null; confidence: number } {
  interface DateCandidate {
    iso: string;
    score: number;
    line: string;
  }

  const today = getTodayISODate();
  const maxReasonableYear = Number(today.slice(0, 4)) + 1;
  const candidates: DateCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const found = extractDatesFromText(line, preferDmy);
    if (found.length === 0) continue;

    const isPositive = DATE_LABEL_POSITIVE_RE.test(line);
    const isNegative = DATE_LABEL_NEGATIVE_RE.test(line);

    for (const f of found) {
      const year = Number(f.iso.slice(0, 4));
      if (year < 2000 || year > maxReasonableYear) continue;

      let score = 40;
      if (f.formatHint === "iso" || f.formatHint === "dmy_text" || f.formatHint === "mdy_text") {
        score += 18; // Unambiguous formats rank higher
      }
      if (isPositive) score += 35;
      if (isNegative) score -= 50;
      // Purchase date is most commonly in the top 55% of receipts
      if (i < Math.max(8, Math.ceil(lines.length * 0.55))) score += 10;
      // Slightly prefer dates not in the distant future
      if (f.iso > today) score -= 25;

      candidates.push({ iso: f.iso, score, line });
    }
  }

  if (candidates.length === 0) {
    return { date: null, confidence: 0 };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  if (best.score < 20) {
    warnings.push("Found date-like text only on expiry/return lines; please verify purchase date manually.");
    return { date: null, confidence: 0 };
  }

  const uniqueGood = new Set(candidates.filter((c) => c.score >= best.score - 10).map((c) => c.iso));
  if (uniqueGood.size > 1) {
    warnings.push(`Multiple possible purchase dates detected (${Array.from(uniqueGood).join(", ")}); please confirm.`);
  }

  const confidence = Math.min(97, Math.max(45, best.score));
  return { date: best.iso, confidence };
}

/** Extracts merchant/store name from header lines and known store hints. */
function extractMerchantName(
  lines: string[]
): { merchantName: string | null; confidence: number; hintCategory: PurchaseCategory | null } {
  const topLines = lines.slice(0, Math.min(12, lines.length));
  let hintCategory: PurchaseCategory | null = null;

  // First pass: check known merchants in the top header zone
  for (let i = 0; i < topLines.length; i++) {
    const line = topLines[i];
    if (MERCHANT_SKIP_RE.test(line)) continue;
    for (const hint of KNOWN_MERCHANT_HINTS) {
      if (hint.match.test(line)) {
        hintCategory = hint.category ?? null;
        // Clean trailing labels like "Tax Invoice" or phone numbers glued to store name
        const cleaned = line
          .replace(/\b(?:tax\s*invoice|retail\s*invoice|receipt|bill)\b.*$/i, "")
          .replace(/\b(?:tel|ph|phone|mob|gstin)[:.\s].*$/i, "")
          .replace(/^[:\-*#\s]+|[:\-*#\s]+$/g, "")
          .trim();
        if (cleaned.length >= 2 && cleaned.length <= 65) {
          return { merchantName: cleaned, confidence: i <= 3 ? 92 : 84, hintCategory };
        }
      }
    }
  }

  // Second pass: explicit "Sold by:" / "Merchant:" / "Store:" label
  for (const line of lines.slice(0, 20)) {
    const m = /\b(?:sold\s*by|merchant|store|vendor|retailer|seller)\s*[:\-]\s*(.+)/i.exec(line);
    if (m) {
      const cleaned = m[1].replace(/\s*[,|].*$/, "").trim();
      if (cleaned.length >= 2 && cleaned.length <= 65 && /[A-Za-z]/.test(cleaned)) {
        return { merchantName: cleaned, confidence: 86, hintCategory };
      }
    }
  }

  // Third pass: pick the strongest clean non-metadata header line near the top
  let bestLine: string | null = null;
  let bestScore = -1;

  for (let i = 0; i < Math.min(6, topLines.length); i++) {
    const line = topLines[i].trim();
    if (line.length < 3 || line.length > 60) continue;
    if (MERCHANT_SKIP_RE.test(line)) continue;
    if (/^\d[\d\s\-/().+]+$/.test(line)) continue; // Pure numbers / phone
    if (/@/.test(line) && !/\s/.test(line)) continue; // Bare email
    if (/\b(?:road|street|st\.|avenue|ave\.|floor|sector|nagar|lane|block|pin\s*[:\-]?\s*\d{5,6})\b/i.test(line)) {
      continue;
    }

    const letters = (line.match(/[A-Za-z]/g) ?? []).length;
    const digits = (line.match(/\d/g) ?? []).length;
    if (letters < 3 || digits > letters) continue;

    let score = 60 - i * 6;
    if (/^[A-Z0-9\s&'.,\-]+$/.test(line)) score += 8; // Store banners are often uppercase
    if (/\b(?:pvt|ltd|inc|llc|store|mart|electronics|retail|corp|india)\b/i.test(line)) score += 10;

    if (score > bestScore) {
      bestScore = score;
      bestLine = line.replace(/^[:\-*#\s]+|[:\-*#\s]+$/g, "").trim();
    }
  }

  if (bestLine) {
    return { merchantName: bestLine, confidence: Math.min(82, Math.max(50, bestScore)), hintCategory };
  }

  return { merchantName: null, confidence: 0, hintCategory };
}

/** Extracts invoice/receipt/order number cleanly, rejecting generic words. */
function extractInvoiceNumber(lines: string[]): { invoiceNumber: string | null; confidence: number } {
  for (let pIdx = 0; pIdx < INVOICE_PATTERNS.length; pIdx++) {
    const pattern = INVOICE_PATTERNS[pIdx];
    for (const line of lines) {
      const match = pattern.exec(line);
      if (!match || !match[1]) continue;
      const candidate = match[1].replace(/[,.;:]+$/, "").trim();
      if (candidate.length < 4 || candidate.length > 28) continue;
      if (INVOICE_STOPWORDS.has(candidate.toLowerCase())) continue;
      // Reject pure years or pure alphabetic English words without digits
      if (!/\d/.test(candidate)) continue;
      if (/^(?:19|20)\d{2}$/.test(candidate)) continue;
      // Reject date-like matches like 15-12-2026
      if (/^\d{1,2}[/\-.]\d{1,2}[/\-.](?:19|20)?\d{2}$/.test(candidate)) continue;

      const confidence = pIdx <= 2 ? 91 : pIdx <= 4 ? 84 : 76;
      return { invoiceNumber: candidate, confidence };
    }
  }
  return { invoiceNumber: null, confidence: 0 };
}

/**
 * Extracts Subtotal, Tax, Discount, and Final Total — resolving conflicts carefully
 * so we never confuse subtotal, tax, discount, or tendered cash with the final total.
 */
function extractAmounts(
  lines: string[],
  warnings: string[]
): {
  totalAmount: number | null;
  subtotalAmount: number | null;
  taxAmount: number | null;
  discountAmount: number | null;
  confidence: number;
} {
  interface TotalCandidate {
    amount: number;
    score: number;
    line: string;
    lineIndex: number;
    hasCurrencyMarker: boolean;
  }

  const totalCandidates: TotalCandidate[] = [];
  let subtotalAmount: number | null = null;
  let taxAmount: number | null = null;
  let discountAmount: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (TOTAL_LINE_RULES.nonMonetaryHeader.test(line)) continue;
    if (TOTAL_LINE_RULES.itemCount.test(line)) continue;

    const nums = extractAmountsFromLine(line);
    if (nums.length === 0) continue;

    // On summary lines, the rightmost number is almost always the amount column
    const amount = nums[nums.length - 1];
    const hasCurrencyMarker = /[₹$€£]|\b(?:inr|rs\.?|usd|eur|gbp)\b/i.test(line);

    if (TOTAL_LINE_RULES.subtotal.test(line)) {
      subtotalAmount = Math.max(subtotalAmount ?? 0, amount);
      continue;
    }

    if (TOTAL_LINE_RULES.discount.test(line)) {
      discountAmount = Math.max(discountAmount ?? 0, amount);
      continue;
    }

    if (TOTAL_LINE_RULES.tax.test(line) && !TOTAL_LINE_RULES.grandTotal.test(line)) {
      taxAmount = Math.round(((taxAmount ?? 0) + amount) * 100) / 100;
      continue;
    }

    if (TOTAL_LINE_RULES.paymentTender.test(line)) {
      continue;
    }

    if (TOTAL_LINE_RULES.shipping.test(line) && !TOTAL_LINE_RULES.grandTotal.test(line)) {
      continue;
    }

    let score = 0;
    if (TOTAL_LINE_RULES.grandTotal.test(line)) {
      score += 90;
    } else if (TOTAL_LINE_RULES.plainTotal.test(line)) {
      score += 70;
    } else if (/\btotal\b/i.test(line)) {
      score += 50;
    } else {
      continue;
    }

    if (hasCurrencyMarker) score += 12;
    // Totals almost always appear in the bottom half of receipts
    if (i >= Math.floor(lines.length * 0.45)) score += 10;
    // Prefer later occurrences when tied (Grand Total follows line subtotals)
    score += Math.min(8, Math.floor((i / Math.max(1, lines.length)) * 8));

    totalCandidates.push({ amount, score, line, lineIndex: i, hasCurrencyMarker });
  }

  // Fallback: if no explicit total line matched, look for the largest currency-marked line near bottom
  if (totalCandidates.length === 0) {
    const startIdx = Math.floor(lines.length * 0.4);
    for (let i = startIdx; i < lines.length; i++) {
      const line = lines[i];
      if (
        TOTAL_LINE_RULES.subtotal.test(line) ||
        TOTAL_LINE_RULES.tax.test(line) ||
        TOTAL_LINE_RULES.discount.test(line) ||
        TOTAL_LINE_RULES.paymentTender.test(line) ||
        TOTAL_LINE_RULES.nonMonetaryHeader.test(line)
      ) {
        continue;
      }
      if (!/[₹$€£]|\b(?:inr|rs\.?|usd|eur|gbp)\b/i.test(line)) continue;
      const nums = extractAmountsFromLine(line);
      if (nums.length > 0) {
        totalCandidates.push({
          amount: nums[nums.length - 1],
          score: 42,
          line,
          lineIndex: i,
          hasCurrencyMarker: true,
        });
      }
    }
    if (totalCandidates.length > 0) {
      warnings.push("No explicit 'Grand Total' label found; estimated total from bottom amount line.");
    }
  }

  if (totalCandidates.length === 0) {
    return {
      totalAmount: null,
      subtotalAmount,
      taxAmount,
      discountAmount,
      confidence: 0,
    };
  }

  // Cross-validation bonus: if Subtotal + Tax - Discount ≈ candidate, boost strongly!
  if (subtotalAmount !== null) {
    const expected = subtotalAmount + (taxAmount ?? 0) - (discountAmount ?? 0);
    for (const cand of totalCandidates) {
      if (Math.abs(cand.amount - expected) <= Math.max(1, expected * 0.01)) {
        cand.score += 28;
      } else if (Math.abs(cand.amount - subtotalAmount) <= 1 && (taxAmount ?? 0) > 0 && cand.score < 85) {
        // Penalize candidate that accidentally equals pre-tax subtotal
        cand.score -= 20;
      }
    }
  }

  totalCandidates.sort((a, b) => b.score - a.score || b.lineIndex - a.lineIndex);
  const winner = totalCandidates[0];
  const confidence = Math.min(98, Math.max(40, winner.score >= 100 ? 96 : winner.score));

  return {
    totalAmount: winner.amount,
    subtotalAmount,
    taxAmount,
    discountAmount,
    confidence,
  };
}

/** Extracts purchased line items when a recognizable item/price table exists. */
function extractLineItems(lines: string[]): { items: ExtractedLineItem[]; confidence: number } {
  const items: ExtractedLineItem[] = [];
  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (ITEM_HEADER_RE.test(line)) {
      inTable = true;
      continue;
    }

    if (inTable && ITEM_SECTION_END_RE.test(line)) {
      break;
    }

    // Never turn summary/metadata lines into products
    if (
      ITEM_SECTION_END_RE.test(line) ||
      TOTAL_LINE_RULES.subtotal.test(line) ||
      TOTAL_LINE_RULES.tax.test(line) ||
      TOTAL_LINE_RULES.discount.test(line) ||
      TOTAL_LINE_RULES.paymentTender.test(line) ||
      TOTAL_LINE_RULES.nonMonetaryHeader.test(line)
    ) {
      continue;
    }

    // Require either being inside an item table OR matching a strong "<name> <price>" receipt row
    const priceMatch =
      /^(.{3,65}?)\s+(?:(\d{1,3})\s*[xX×]\s*(?:[₹$€£]|Rs\.?)?\s*(\d[\d.,]*)\s+)?(?:₹|Rs\.?|INR|USD|EUR|GBP|\$|€|£)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2}|\d{3,6})\s*$/.exec(
        line
      );

    if (!priceMatch) continue;
    if (!inTable && !/[₹$€£]|\.\d{2}\b|\b\d+\s*[xX×]\s*\d/.test(line)) continue;

    const rawName = priceMatch[1].replace(/\s+\d{1,3}\s*$/, "").trim();
    if (rawName.length < 3 || !/[A-Za-z]{2,}/.test(rawName)) continue;
    if (MERCHANT_SKIP_RE.test(rawName)) continue;
    if (/\b(?:total|subtotal|tax|gst|vat|discount|cash|change|card|shipping|delivery|round)\b/i.test(rawName)) {
      continue;
    }

    const totalPrice = parseMoneyNumber(priceMatch[4]);
    if (totalPrice === null) continue;

    const qty = priceMatch[2] ? Number(priceMatch[2]) : null;
    const unitPrice = priceMatch[3] ? parseMoneyNumber(priceMatch[3]) : null;

    // Avoid adding duplicate identical lines
    if (items.some((existing) => existing.name === rawName && existing.totalPrice === totalPrice)) {
      continue;
    }

    items.push({
      name: rawName.replace(/^[•\-*]\s*/, "").trim(),
      quantity: qty && Number.isFinite(qty) ? qty : null,
      unitPrice,
      totalPrice,
    });

    if (items.length >= 25) break;
  }

  return {
    items,
    confidence: items.length > 0 ? Math.min(86, 55 + items.length * 6) : 0,
  };
}

/** Extracts warranty phrases ONLY when explicitly mentioned in the receipt text. */
function extractWarranty(lines: string[], preferDmy: boolean): { match: WarrantyPhraseMatch | null; confidence: number } {
  const joined = lines.join("\n");

  if (WARRANTY_PATTERNS.noWarranty.test(joined)) {
    const m = WARRANTY_PATTERNS.noWarranty.exec(joined);
    return {
      match: {
        durationMonths: 0,
        durationYears: 0,
        durationDays: 0,
        explicitExpiryDate: null,
        provider: null,
        matchedText: m?.[0] ?? "No warranty",
      },
      confidence: 85,
    };
  }

  let durationMonths: number | null = null;
  let durationYears: number | null = null;
  let durationDays: number | null = null;
  let explicitExpiryDate: string | null = null;
  let provider: string | null = null;
  let matchedText = "";

  for (const pattern of [
    WARRANTY_PATTERNS.durationBeforeKeyword,
    WARRANTY_PATTERNS.keywordBeforeDuration,
  ]) {
    const m = pattern.exec(joined);
    if (m) {
      const value = Number(m[1]);
      const unit = m[2].toLowerCase();
      if (Number.isFinite(value) && value > 0 && value <= 240) {
        if (unit.startsWith("year") || unit.startsWith("yr")) {
          durationYears = value;
          durationMonths = value * 12;
        } else if (unit.startsWith("month") || unit.startsWith("mo")) {
          durationMonths = value;
        } else if (unit.startsWith("day")) {
          durationDays = value;
          durationMonths = Math.max(1, Math.round(value / 30));
        }
        matchedText = m[0].trim();
        break;
      }
    }
  }

  for (const line of lines) {
    const expMatch = WARRANTY_PATTERNS.explicitExpiryLine.exec(line);
    if (expMatch) {
      const dates = extractDatesFromText(expMatch[1], preferDmy);
      if (dates.length > 0 && isValidISODate(dates[0].iso)) {
        explicitExpiryDate = dates[0].iso;
        if (!matchedText) matchedText = line.trim();
        break;
      }
    }
  }

  const provMatch = WARRANTY_PATTERNS.providerLine.exec(joined);
  if (provMatch?.[1]) {
    provider = provMatch[1].trim().replace(/[.;,]+$/, "");
  }

  if (durationMonths === null && explicitExpiryDate === null && provider === null) {
    return { match: null, confidence: 0 };
  }

  return {
    match: {
      durationMonths,
      durationYears,
      durationDays,
      explicitExpiryDate,
      provider,
      matchedText,
    },
    confidence: durationMonths !== null || explicitExpiryDate !== null ? 86 : 65,
  };
}

/** Extracts return-period phrases ONLY when explicitly mentioned in the receipt text. */
function extractReturnPolicy(lines: string[], preferDmy: boolean): { match: ReturnPolicyMatch | null; confidence: number } {
  const joined = lines.join("\n");

  if (RETURN_PATTERNS.nonReturnable.test(joined)) {
    const m = RETURN_PATTERNS.nonReturnable.exec(joined);
    return {
      match: {
        periodDays: 0,
        explicitDeadline: null,
        nonReturnable: true,
        matchedText: m?.[0] ?? "Non-returnable",
      },
      confidence: 88,
    };
  }

  let periodDays: number | null = null;
  let explicitDeadline: string | null = null;
  let matchedText = "";

  for (const pattern of [
    RETURN_PATTERNS.durationBeforeKeyword,
    RETURN_PATTERNS.keywordBeforeDuration,
  ]) {
    const m = pattern.exec(joined);
    if (m) {
      const value = Number(m[1]);
      if (Number.isFinite(value) && value > 0 && value <= 365) {
        periodDays = value;
        matchedText = m[0].trim();
        break;
      }
    }
  }

  for (const line of lines) {
    const dlMatch = RETURN_PATTERNS.explicitDeadlineLine.exec(line);
    if (dlMatch) {
      const dates = extractDatesFromText(dlMatch[1], preferDmy);
      if (dates.length > 0 && isValidISODate(dates[0].iso)) {
        explicitDeadline = dates[0].iso;
        if (!matchedText) matchedText = line.trim();
        break;
      }
    }
  }

  if (periodDays === null && explicitDeadline === null) {
    return { match: null, confidence: 0 };
  }

  return {
    match: {
      periodDays,
      explicitDeadline,
      nonReturnable: false,
      matchedText,
    },
    confidence: 84,
  };
}

/** Suggests a UI category based on merchant/product keywords (returns null if unsure). */
function suggestCategory(
  hintCategory: PurchaseCategory | null,
  joinedText: string
): PurchaseCategory | null {
  if (hintCategory) return hintCategory;
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.pattern.test(joinedText)) {
      return rule.category;
    }
  }
  return null;
}

/**
 * Main entry point: parses unstructured OCR/PDF receipt text into structured data.
 * Never fabricates missing fields — absent values remain `null`.
 */
export function parseReceiptText(rawText: string): ExtractedReceiptData {
  const cleanedText = cleanOcrText(rawText);
  const warnings: string[] = [];

  if (!cleanedText) {
    return {
      merchantName: null,
      purchaseDate: null,
      totalAmount: null,
      subtotalAmount: null,
      taxAmount: null,
      discountAmount: null,
      currency: null,
      invoiceNumber: null,
      items: [],
      warrantyDuration: null,
      returnPeriod: null,
      suggestedCategory: null,
      confidence: {
        merchantName: 0,
        purchaseDate: 0,
        totalAmount: 0,
        currency: 0,
        invoiceNumber: 0,
        items: 0,
        warrantyDuration: 0,
        returnPeriod: 0,
      },
      rawText,
      cleanedText: "",
      warnings: ["No readable text was found in this document."],
    };
  }

  const lines = cleanedText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const { currency, confidence: currencyConf } = extractCurrency(lines);
  // Default to DMY for INR/GBP/EUR and MDY for USD when numeric date is ambiguous (e.g. 05/06/2026)
  const preferDmy = currency !== "USD";

  const { merchantName, confidence: merchantConf, hintCategory } = extractMerchantName(lines);
  const { date: purchaseDate, confidence: dateConf } = extractPurchaseDate(lines, preferDmy, warnings);
  const { invoiceNumber, confidence: invoiceConf } = extractInvoiceNumber(lines);
  const amounts = extractAmounts(lines, warnings);
  const { items, confidence: itemsConf } = extractLineItems(lines);
  const { match: warrantyDuration, confidence: warrantyConf } = extractWarranty(lines, preferDmy);
  const { match: returnPeriod, confidence: returnConf } = extractReturnPolicy(lines, preferDmy);

  const suggestedCategory = suggestCategory(
    hintCategory,
    `${merchantName ?? ""} ${items.map((i) => i.name).join(" ")}`
  );

  if (!merchantName) warnings.push("Merchant/store name could not be identified.");
  if (!purchaseDate) warnings.push("Purchase date was not found or could not be validated.");
  if (amounts.totalAmount === null) warnings.push("Total amount could not be reliably extracted.");
  if (!invoiceNumber) warnings.push("Invoice/receipt number was not detected.");

  const confidence: FieldConfidenceMap = {
    merchantName: merchantConf,
    purchaseDate: dateConf,
    totalAmount: amounts.confidence,
    currency: currencyConf,
    invoiceNumber: invoiceConf,
    items: itemsConf,
    warrantyDuration: warrantyConf,
    returnPeriod: returnConf,
  };

  return {
    merchantName,
    purchaseDate,
    totalAmount: amounts.totalAmount,
    subtotalAmount: amounts.subtotalAmount,
    taxAmount: amounts.taxAmount,
    discountAmount: amounts.discountAmount,
    currency,
    invoiceNumber,
    items,
    warrantyDuration,
    returnPeriod,
    suggestedCategory,
    confidence,
    rawText,
    cleanedText,
    warnings,
  };
}
