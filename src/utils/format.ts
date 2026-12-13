import type { CurrencyCode, DateFormatOption, Purchase, ReturnStatus, WarrantyStatus } from "@/types/recipio";

const CURRENCY_RATES: Record<CurrencyCode, { symbol: string; rate: number; locale: string }> = {
  INR: { symbol: "₹", rate: 1, locale: "en-IN" },
  USD: { symbol: "$", rate: 0.012, locale: "en-US" },
  EUR: { symbol: "€", rate: 0.011, locale: "de-DE" },
  GBP: { symbol: "£", rate: 0.0094, locale: "en-GB" },
};

export function getCurrencySymbol(currency: CurrencyCode = "INR"): string {
  return CURRENCY_RATES[currency].symbol;
}

export function addMonthsToDate(dateStr: string, months: number): string {
  if (!dateStr || months <= 0) return "";
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function formatCurrency(amountInInr: number, currency: CurrencyCode = "INR", compact = false): string {
  const cfg = CURRENCY_RATES[currency];
  const converted = Math.round(amountInInr * cfg.rate);

  if (compact) {
    if (converted >= 1000) {
      return `${cfg.symbol}${(converted / 1000).toFixed(1)}k`;
    }
    return `${cfg.symbol}${converted.toLocaleString(cfg.locale)}`;
  }

  return `${cfg.symbol}${converted.toLocaleString(cfg.locale)}`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(dateStr: string, format: DateFormatOption = "DD MMM YYYY"): string {
  if (!dateStr) return "—";
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const [year, month, day] = parts;
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const mmm = MONTHS_SHORT[month - 1] ?? mm;

  if (format === "DD/MM/YYYY") return `${dd}/${mm}/${year}`;
  if (format === "YYYY-MM-DD") return `${year}-${mm}-${dd}`;
  return `${dd} ${mmm} ${year}`;
}

/**
 * Reference "today" aligned with the Figma workspace (2026-12-07) when no override is passed,
 * so the seeded demo timelines (5 days left -> 12 Dec 2026, Closes tomorrow -> 08 Dec 2026)
 * remain crisp and realistic.
 */
export const DEMO_REFERENCE_DATE = "2026-12-07";

export function daysBetween(fromDateStr: string, toDateStr: string): number {
  if (!fromDateStr || !toDateStr) return 0;
  const from = new Date(`${fromDateStr}T00:00:00Z`).getTime();
  const to = new Date(`${toDateStr}T00:00:00Z`).getTime();
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function getWarrantyStatus(purchase: Purchase, refDate = DEMO_REFERENCE_DATE): WarrantyStatus {
  if (!purchase.warrantyExpiryDate || purchase.warrantyDurationMonths <= 0) {
    return "none";
  }
  const daysLeft = daysBetween(refDate, purchase.warrantyExpiryDate);
  if (daysLeft <= 0) return "expired";
  if (daysLeft <= 14) return "expiring_soon";
  return "active";
}

export function getWarrantyDaysLeft(purchase: Purchase, refDate = DEMO_REFERENCE_DATE): number {
  if (!purchase.warrantyExpiryDate || purchase.warrantyDurationMonths <= 0) return 0;
  return Math.max(0, daysBetween(refDate, purchase.warrantyExpiryDate));
}

export function getWarrantyCoverageElapsedPct(purchase: Purchase, refDate = DEMO_REFERENCE_DATE): number {
  if (!purchase.warrantyStartDate || !purchase.warrantyExpiryDate || purchase.warrantyDurationMonths <= 0) {
    return 0;
  }
  const total = Math.max(1, daysBetween(purchase.warrantyStartDate, purchase.warrantyExpiryDate));
  const elapsed = Math.max(0, daysBetween(purchase.warrantyStartDate, refDate));
  return Math.min(100, Math.round((elapsed / total) * 100));
}

export function getReturnStatus(purchase: Purchase, refDate = DEMO_REFERENCE_DATE): ReturnStatus {
  if (!purchase.returnDeadline) return "none";
  const daysLeft = daysBetween(refDate, purchase.returnDeadline);
  if (daysLeft < 0) return "closed";
  if (daysLeft <= 2) return "closing_soon";
  return "open";
}

export function getReturnDaysLeft(purchase: Purchase, refDate = DEMO_REFERENCE_DATE): number {
  if (!purchase.returnDeadline) return 0;
  return Math.max(0, daysBetween(refDate, purchase.returnDeadline));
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

function addDays(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function filterPurchasesByRange(
  purchases: Purchase[],
  range: "7d" | "30d" | "6m" | "1y" | "custom",
  customStart = "2026-07-01",
  customEnd = "2026-12-31",
  refDate = DEMO_REFERENCE_DATE
): Purchase[] {
  if (range === "7d") {
    const start = addDays(refDate, -6);
    return purchases.filter((p) => p.purchaseDate >= start && p.purchaseDate <= refDate);
  }
  if (range === "30d") {
    const start = addDays(refDate, -29);
    return purchases.filter((p) => p.purchaseDate >= start && p.purchaseDate <= refDate);
  }
  if (range === "6m") {
    const [y, m] = refDate.split("-").map(Number);
    const startDate = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
    return purchases.filter((p) => p.purchaseDate >= startDate && p.purchaseDate <= `${y}-${String(m).padStart(2, "0")}-31`);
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
  customStart = "2026-07-01",
  customEnd = "2026-12-31",
  refDate = DEMO_REFERENCE_DATE
): SpendingPoint[] {
  if (range === "7d") {
    const days: SpendingPoint[] = [];
    for (let i = 6; i >= 0; i--) {
      const dateStr = addDays(refDate, -i);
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
      { label: "W1", full: "Week 1 (Nov 08–14)", start: addDays(refDate, -29), end: addDays(refDate, -23) },
      { label: "W2", full: "Week 2 (Nov 15–21)", start: addDays(refDate, -22), end: addDays(refDate, -16) },
      { label: "W3", full: "Week 3 (Nov 22–28)", start: addDays(refDate, -15), end: addDays(refDate, -9) },
      { label: "W4", full: "Week 4 (Nov 29–Dec 07)", start: addDays(refDate, -8), end: refDate },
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
