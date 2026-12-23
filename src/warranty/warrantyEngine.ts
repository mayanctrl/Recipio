/**
 * Warranty & Return-Period Calculation Engine.
 *
 * Rules enforced by design:
 * 1. Never assume warranty starts on purchase date unless caller explicitly passes it.
 * 2. Never invent a warranty duration or return period when missing.
 * 3. Handle month-end clamping, leap years, invalid dates, and timezone safety
 *    by delegating all calendar arithmetic to `utils/dateUtils.ts`.
 */

import type { Purchase, ReturnStatus, WarrantyStatus } from "@/types/recipio";
import {
  addDaysSafe,
  addMonthsSafe,
  diffCalendarDays,
  getTodayISODate,
  isValidISODate,
} from "@/utils/dateUtils";

export interface WarrantyCalculationInput {
  startDate?: string | null;
  durationMonths?: number | null;
  durationYears?: number | null;
  explicitExpiryDate?: string | null;
}

export interface WarrantyEvaluation {
  status: WarrantyStatus;
  hasWarranty: boolean;
  isActive: boolean;
  isExpired: boolean;
  isValid: boolean;
  startDate: string;
  expiryDate: string;
  totalDurationMonths: number;
  /** Positive days remaining until expiry (0 when expired or missing). */
  daysRemaining: number;
  /** Days elapsed since expiry (0 when active or missing). */
  daysOverdue: number;
  /** Percentage of total coverage elapsed (0–100). */
  elapsedPct: number;
  label: string;
}

export interface ReturnEvaluation {
  status: ReturnStatus;
  hasReturnWindow: boolean;
  isEligible: boolean;
  isExpired: boolean;
  isValid: boolean;
  purchaseDate: string;
  returnDeadline: string;
  daysRemaining: number;
  daysOverdue: number;
  label: string;
}

export const WARRANTY_EXPIRING_SOON_DAYS = 14;
export const RETURN_CLOSING_SOON_DAYS = 2;

/**
 * Calculates total warranty months from optional months and/or years.
 * Returns 0 when neither is present or positive.
 */
export function resolveTotalWarrantyMonths(
  durationMonths?: number | null,
  durationYears?: number | null
): number {
  const m = typeof durationMonths === "number" && Number.isFinite(durationMonths) && durationMonths > 0
    ? Math.trunc(durationMonths)
    : 0;
  const y = typeof durationYears === "number" && Number.isFinite(durationYears) && durationYears > 0
    ? Math.trunc(durationYears)
    : 0;
  return m + y * 12;
}

/**
 * Calculates warranty expiration date (`YYYY-MM-DD`) safely.
 * Prefers `explicitExpiryDate` if valid (e.g., manual override or explicit text on invoice).
 * Otherwise computes `startDate + (durationYears * 12 + durationMonths)`.
 * Returns `""` when insufficient or invalid inputs are provided.
 */
export function calculateWarrantyExpiry(input: WarrantyCalculationInput): string {
  if (input.explicitExpiryDate && isValidISODate(input.explicitExpiryDate)) {
    return input.explicitExpiryDate.trim();
  }

  const totalMonths = resolveTotalWarrantyMonths(input.durationMonths, input.durationYears);
  if (totalMonths <= 0) return "";
  if (!input.startDate || !isValidISODate(input.startDate)) return "";

  return addMonthsSafe(input.startDate, totalMonths);
}

/**
 * Calculates return deadline (`YYYY-MM-DD`) from a purchase date and return period in days.
 * Returns `""` if either value is missing/invalid/non-positive.
 */
export function calculateReturnDeadline(
  purchaseDate: string | null | undefined,
  returnPeriodDays: number | null | undefined
): string {
  if (!purchaseDate || !isValidISODate(purchaseDate)) return "";
  if (typeof returnPeriodDays !== "number" || !Number.isFinite(returnPeriodDays) || returnPeriodDays <= 0) {
    return "";
  }
  return addDaysSafe(purchaseDate, Math.trunc(returnPeriodDays));
}

/**
 * Evaluates full warranty state against `referenceDate` (defaults to real LOCAL today).
 */
export function evaluateWarranty(
  purchase: Pick<
    Purchase,
    "warrantyDurationMonths" | "warrantyStartDate" | "warrantyExpiryDate"
  >,
  referenceDate: string = getTodayISODate()
): WarrantyEvaluation {
  const startDate = isValidISODate(purchase.warrantyStartDate)
    ? purchase.warrantyStartDate.trim()
    : "";

  // Use explicit expiry if valid; otherwise compute only when BOTH startDate and duration exist
  const hasDuration =
    typeof purchase.warrantyDurationMonths === "number" &&
    Number.isFinite(purchase.warrantyDurationMonths) &&
    purchase.warrantyDurationMonths > 0;

  const expiryDate = isValidISODate(purchase.warrantyExpiryDate)
    ? purchase.warrantyExpiryDate.trim()
    : hasDuration && startDate
    ? addMonthsSafe(startDate, purchase.warrantyDurationMonths)
    : "";

  if (!expiryDate) {
    return {
      status: "none",
      hasWarranty: false,
      isActive: false,
      isExpired: false,
      isValid: !purchase.warrantyExpiryDate, // False only when user supplied an invalid date string
      startDate,
      expiryDate: "",
      totalDurationMonths: hasDuration ? purchase.warrantyDurationMonths : 0,
      daysRemaining: 0,
      daysOverdue: 0,
      elapsedPct: 0,
      label: "No Warranty",
    };
  }

  const rawDiff = diffCalendarDays(referenceDate, expiryDate);
  if (rawDiff === null) {
    return {
      status: "none",
      hasWarranty: false,
      isActive: false,
      isExpired: false,
      isValid: false,
      startDate,
      expiryDate,
      totalDurationMonths: hasDuration ? purchase.warrantyDurationMonths : 0,
      daysRemaining: 0,
      daysOverdue: 0,
      elapsedPct: 0,
      label: "Invalid Date",
    };
  }

  // Coverage progress percentage (only computable when a valid startDate precedes expiryDate)
  let elapsedPct = 0;
  if (startDate) {
    const totalDays = diffCalendarDays(startDate, expiryDate);
    const elapsedDays = diffCalendarDays(startDate, referenceDate);
    if (totalDays !== null && totalDays > 0 && elapsedDays !== null) {
      elapsedPct = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));
    } else if (rawDiff <= 0) {
      elapsedPct = 100;
    }
  } else if (rawDiff <= 0) {
    elapsedPct = 100;
  }

  if (rawDiff <= 0) {
    return {
      status: "expired",
      hasWarranty: true,
      isActive: false,
      isExpired: true,
      isValid: true,
      startDate,
      expiryDate,
      totalDurationMonths: hasDuration ? purchase.warrantyDurationMonths : 0,
      daysRemaining: 0,
      daysOverdue: Math.abs(rawDiff),
      elapsedPct: 100,
      label: rawDiff === 0 ? "Expired today" : `Expired ${Math.abs(rawDiff)}d ago`,
    };
  }

  if (rawDiff <= WARRANTY_EXPIRING_SOON_DAYS) {
    return {
      status: "expiring_soon",
      hasWarranty: true,
      isActive: true,
      isExpired: false,
      isValid: true,
      startDate,
      expiryDate,
      totalDurationMonths: hasDuration ? purchase.warrantyDurationMonths : 0,
      daysRemaining: rawDiff,
      daysOverdue: 0,
      elapsedPct,
      label: rawDiff === 1 ? "Expires tomorrow" : `${rawDiff} days left`,
    };
  }

  return {
    status: "active",
    hasWarranty: true,
    isActive: true,
    isExpired: false,
    isValid: true,
    startDate,
    expiryDate,
    totalDurationMonths: hasDuration ? purchase.warrantyDurationMonths : 0,
    daysRemaining: rawDiff,
    daysOverdue: 0,
    elapsedPct,
    label: `${rawDiff} days left`,
  };
}

/**
 * Evaluates return-window eligibility against `referenceDate` (defaults to real LOCAL today).
 */
export function evaluateReturnWindow(
  purchase: Pick<Purchase, "purchaseDate" | "returnDeadline" | "returnPeriodDays">,
  referenceDate: string = getTodayISODate()
): ReturnEvaluation {
  const purchaseDate = isValidISODate(purchase.purchaseDate)
    ? purchase.purchaseDate.trim()
    : "";

  const returnDeadline = isValidISODate(purchase.returnDeadline)
    ? purchase.returnDeadline.trim()
    : calculateReturnDeadline(purchaseDate, purchase.returnPeriodDays ?? null);

  if (!returnDeadline) {
    return {
      status: "none",
      hasReturnWindow: false,
      isEligible: false,
      isExpired: false,
      isValid: !purchase.returnDeadline,
      purchaseDate,
      returnDeadline: "",
      daysRemaining: 0,
      daysOverdue: 0,
      label: "No Return Window",
    };
  }

  const rawDiff = diffCalendarDays(referenceDate, returnDeadline);
  if (rawDiff === null) {
    return {
      status: "none",
      hasReturnWindow: false,
      isEligible: false,
      isExpired: false,
      isValid: false,
      purchaseDate,
      returnDeadline,
      daysRemaining: 0,
      daysOverdue: 0,
      label: "Invalid Date",
    };
  }

  if (rawDiff < 0) {
    return {
      status: "closed",
      hasReturnWindow: true,
      isEligible: false,
      isExpired: true,
      isValid: true,
      purchaseDate,
      returnDeadline,
      daysRemaining: 0,
      daysOverdue: Math.abs(rawDiff),
      label: "Window closed",
    };
  }

  if (rawDiff <= RETURN_CLOSING_SOON_DAYS) {
    return {
      status: "closing_soon",
      hasReturnWindow: true,
      isEligible: true,
      isExpired: false,
      isValid: true,
      purchaseDate,
      returnDeadline,
      daysRemaining: rawDiff,
      daysOverdue: 0,
      label: rawDiff === 0 ? "Closes today" : rawDiff === 1 ? "Closes tomorrow" : `${rawDiff} days left`,
    };
  }

  return {
    status: "open",
    hasReturnWindow: true,
    isEligible: true,
    isExpired: false,
    isValid: true,
    purchaseDate,
    returnDeadline,
    daysRemaining: rawDiff,
    daysOverdue: 0,
    label: `${rawDiff} days left`,
  };
}

/** Human-friendly label for a warranty duration in months. */
export function formatWarrantyDurationLabel(months: number | null | undefined): string {
  if (!months || months <= 0) return "None";
  if (months % 12 === 0) {
    const yrs = months / 12;
    return `${yrs} ${yrs === 1 ? "Year" : "Years"} (${months} Months)`;
  }
  return `${months} ${months === 1 ? "Month" : "Months"}`;
}
