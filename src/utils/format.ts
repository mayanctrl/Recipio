import type { CurrencyCode, DateFormatOption, Purchase, ReturnStatus, WarrantyStatus } from "@/types/recipio";
import {
  addDaysSafe,
  addMonthsSafe,
  diffCalendarDays,
  getTodayISODate,
  isValidISODate,
} from "@/utils/dateUtils";
import { evaluateReturnWindow, evaluateWarranty } from "@/warranty/warrantyEngine";

/**
 * Display conversion rates relative to INR (base currency for analytics totals).
 * Note: For exact receipt fidelity, scanned receipts also store `originalAmount`
 * and `currency` separately on the `Purchase` record.
 */
const CURRENCY_RATES: Record<CurrencyCode, { symbol: string; rate: number; locale: string }> = {
  INR: { symbol: "₹", rate: 1, locale: "en-IN" },
  USD: { symbol: "$", rate: 0.012, locale: "en-US" },
  EUR: { symbol: "€", rate: 0.011, locale: "de-DE" },
  GBP: { symbol: "£", rate: 0.0094, locale: "en-GB" },
};

/** Converts an amount printed in `fromCurrency` into the base INR unit used for vault totals. */
export function convertToBaseInr(amount: number, fromCurrency: CurrencyCode): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const rate = CURRENCY_RATES[fromCurrency]?.rate || 1;
  return Math.round(amount / rate);
}

export function getCurrencySymbol(currency: CurrencyCode = "INR"): string {
  return CURRENCY_RATES[currency]?.symbol ?? "₹";
}

export function addMonthsToDate(dateStr: string, months: number): string {
  if (!dateStr || months <= 0) return "";
  return addMonthsSafe(dateStr, months);
}

export function formatCurrency(amountInInr: number, currency: CurrencyCode = "INR", compact = false): string {
  const cfg = CURRENCY_RATES[currency] ?? CURRENCY_RATES.INR;
  const safeAmount = Number.isFinite(amountInInr) ? amountInInr : 0;
  const converted = Math.round(safeAmount * cfg.rate);

  if (compact) {
    if (Math.abs(converted) >= 1000) {
      return `${cfg.symbol}${(converted / 1000).toFixed(1)}k`;
    }
    return `${cfg.symbol}${converted.toLocaleString(cfg.locale)}`;
  }

  return `${cfg.symbol}${converted.toLocaleString(cfg.locale)}`;
}

/** Formats an amount directly in its own currency without INR rate conversion. */
export function formatNativeAmount(amount: number, currency: CurrencyCode = "INR"): string {
  const cfg = CURRENCY_RATES[currency] ?? CURRENCY_RATES.INR;
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return `${cfg.symbol}${safeAmount.toLocaleString(cfg.locale, {
    minimumFractionDigits: Number.isInteger(safeAmount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(dateStr: string, format: DateFormatOption = "DD MMM YYYY"): string {
  if (!dateStr) return "—";
  if (!isValidISODate(dateStr)) return dateStr;
  const [year, month, day] = dateStr.split("-").map(Number);
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const mmm = MONTHS_SHORT[month - 1] ?? mm;

  if (format === "DD/MM/YYYY") return `${dd}/${mm}/${year}`;
  if (format === "YYYY-MM-DD") return `${year}-${mm}-${dd}`;
  return `${dd} ${mmm} ${year}`;
}

/** Returns real local today's ISO date (`YYYY-MM-DD`). */
export function getReferenceToday(): string {
  return getTodayISODate();
}

export function daysBetween(fromDateStr: string, toDateStr: string): number {
  return diffCalendarDays(fromDateStr, toDateStr) ?? 0;
}

export function getWarrantyStatus(purchase: Purchase, refDate: string = getTodayISODate()): WarrantyStatus {
  return evaluateWarranty(purchase, refDate).status;
}

export function getWarrantyDaysLeft(purchase: Purchase, refDate: string = getTodayISODate()): number {
  return evaluateWarranty(purchase, refDate).daysRemaining;
}

export function getWarrantyCoverageElapsedPct(
  purchase: Purchase,
  refDate: string = getTodayISODate()
): number {
  return evaluateWarranty(purchase, refDate).elapsedPct;
}

export function getReturnStatus(purchase: Purchase, refDate: string = getTodayISODate()): ReturnStatus {
  return evaluateReturnWindow(purchase, refDate).status;
}

export function getReturnDaysLeft(purchase: Purchase, refDate: string = getTodayISODate()): number {
  return evaluateReturnWindow(purchase, refDate).daysRemaining;
}

export interface SpendingPoint {
  month: string;
  fullMonth: string;
  amount: number;
}

const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function filterPurchasesByRange(
  purchases: Purchase[],
  range: "7d" | "30d" | "6m" | "1y" | "custom",
  customStart = "",
  customEnd = "",
  refDate: string = getTodayISODate()
): Purchase[] {
  if (range === "7d") {
    const start = addDaysSafe(refDate, -6);
    return purchases.filter((p) => p.purchaseDate >= start && p.purchaseDate <= refDate);
  }
  if (range === "30d") {
    const start = addDaysSafe(refDate, -29);
    return purchases.filter((p) => p.purchaseDate >= start && p.purchaseDate <= refDate);
  }
  if (range === "6m") {
    const [y, m] = refDate.split("-").map(Number);
    const startDate = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
    return purchases.filter(
      (p) => p.purchaseDate >= startDate && p.purchaseDate <= `${y}-${String(m).padStart(2, "0")}-31`
    );
  }
  if (range === "1y") {
    const year = refDate.slice(0, 4);
    return purchases.filter((p) => p.purchaseDate >= `${year}-01-01` && p.purchaseDate <= `${year}-12-31`);
  }
  return purchases.filter((p) => {
    if (customStart && p.purchaseDate < customStart) return false;
    if (customEnd && p.purchaseDate > customEnd) return false;
    return true;
  });
}

export function buildSpendingSeries(
  purchases: Purchase[],
  range: "7d" | "30d" | "6m" | "1y" | "custom",
  customStart = "",
  customEnd = "",
  refDate: string = getTodayISODate()
): SpendingPoint[] {
  if (range === "7d") {
    const days: SpendingPoint[] = [];
    for (let i = 6; i >= 0; i--) {
      const dateStr = addDaysSafe(refDate, -i);
      const [, mm, dd] = dateStr.split("-").map(Number);
      const shortLabel = `${String(dd).padStart(2, "0")} ${MONTHS_SHORT[mm - 1]}`;
      const amount = purchases
        .filter((p) => p.purchaseDate === dateStr)
        .reduce((s, p) => s + p.amount, 0);
      days.push({ month: shortLabel, fullMonth: formatDate(dateStr), amount });
    }
    return days;
  }

  if (range === "30d") {
    const buckets: Array<{ label: string; full: string; start: string; end: string }> = [
      {
        label: "W1",
        full: `Week 1 (${formatDate(addDaysSafe(refDate, -29), "DD MMM YYYY").slice(0, 6)}–${formatDate(
          addDaysSafe(refDate, -23),
          "DD MMM YYYY"
        ).slice(0, 6)})`,
        start: addDaysSafe(refDate, -29),
        end: addDaysSafe(refDate, -23),
      },
      {
        label: "W2",
        full: `Week 2 (${formatDate(addDaysSafe(refDate, -22), "DD MMM YYYY").slice(0, 6)}–${formatDate(
          addDaysSafe(refDate, -16),
          "DD MMM YYYY"
        ).slice(0, 6)})`,
        start: addDaysSafe(refDate, -22),
        end: addDaysSafe(refDate, -16),
      },
      {
        label: "W3",
        full: `Week 3 (${formatDate(addDaysSafe(refDate, -15), "DD MMM YYYY").slice(0, 6)}–${formatDate(
          addDaysSafe(refDate, -9),
          "DD MMM YYYY"
        ).slice(0, 6)})`,
        start: addDaysSafe(refDate, -15),
        end: addDaysSafe(refDate, -9),
      },
      {
        label: "W4",
        full: `Week 4 (${formatDate(addDaysSafe(refDate, -8), "DD MMM YYYY").slice(0, 6)}–${formatDate(
          refDate,
          "DD MMM YYYY"
        ).slice(0, 6)})`,
        start: addDaysSafe(refDate, -8),
        end: refDate,
      },
    ];
    return buckets.map((b) => ({
      month: b.label,
      fullMonth: b.full,
      amount: purchases
        .filter((p) => p.purchaseDate >= b.start && p.purchaseDate <= b.end)
        .reduce((s, p) => s + p.amount, 0),
    }));
  }

  if (range === "6m") {
    const [y, m] = refDate.split("-").map(Number);
    const points: SpendingPoint[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      const ym = d.toISOString().slice(0, 7);
      const mIdx = d.getUTCMonth();
      const amount = purchases
        .filter((p) => p.purchaseDate.startsWith(ym))
        .reduce((s, p) => s + p.amount, 0);
      points.push({
        month: MONTHS_SHORT[mIdx],
        fullMonth: `${MONTHS_FULL[mIdx]} ${d.getUTCFullYear()}`,
        amount,
      });
    }
    return points;
  }

  if (range === "1y") {
    const year = refDate.slice(0, 4);
    return MONTHS_SHORT.map((mShort, idx) => {
      const ym = `${year}-${String(idx + 1).padStart(2, "0")}`;
      const amount = purchases
        .filter((p) => p.purchaseDate.startsWith(ym))
        .reduce((s, p) => s + p.amount, 0);
      return {
        month: mShort,
        fullMonth: `${MONTHS_FULL[idx]} ${year}`,
        amount,
      };
    });
  }

  // Custom range: group by YYYY-MM
  const filtered = filterPurchasesByRange(purchases, "custom", customStart, customEnd, refDate);
  const byMonth = new Map<string, number>();
  for (const p of filtered) {
    const ym = p.purchaseDate.slice(0, 7);
    if (ym.length === 7) {
      byMonth.set(ym, (byMonth.get(ym) ?? 0) + p.amount);
    }
  }
  const sortedKeys = Array.from(byMonth.keys()).sort();
  if (sortedKeys.length === 0) {
    return [{ month: "No Data", fullMonth: "Selected Range", amount: 0 }];
  }
  return sortedKeys.map((ym) => {
    const [yr, mo] = ym.split("-").map(Number);
    return {
      month: `${MONTHS_SHORT[mo - 1]} '${String(yr).slice(2)}`,
      fullMonth: `${MONTHS_FULL[mo - 1]} ${yr}`,
      amount: byMonth.get(ym) ?? 0,
    };
  });
}
