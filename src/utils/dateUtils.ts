/**
 * Timezone-safe calendar date utilities for Recipio.
 *
 * Why this exists:
 * JavaScript's `new Date("2026-12-15")` parses as UTC midnight, while
 * `new Date()` uses local time. Mixing the two causes off-by-one bugs
 * in IST (+05:30), PST (-08:00), and during DST transitions.
 *
 * Design choice:
 * Represent every purchase/warranty/return date as a pure calendar string
 * `"YYYY-MM-DD"` and perform arithmetic using integer `(year, month, day)`
 * tuples backed by UTC midnight only for exact calendar math.
 */

export interface CalendarDate {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Returns whether a Gregorian year is a leap year. */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Returns exact number of days in a 1-indexed month (1 = Jan, 12 = Dec). */
export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/** Parses and validates a strict `YYYY-MM-DD` string. Returns null if invalid. */
export function parseISODate(dateStr: string | null | undefined): CalendarDate | null {
  if (!dateStr || typeof dateStr !== "string") return null;
  const trimmed = dateStr.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900 || year > 2200) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;

  return { year, month, day };
}

/** Validates whether a string is a real Gregorian calendar date in `YYYY-MM-DD`. */
export function isValidISODate(dateStr: string | null | undefined): boolean {
  return parseISODate(dateStr) !== null;
}

/** Formats a validated calendar tuple into `YYYY-MM-DD`. */
export function formatISODate(parts: CalendarDate): string {
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's calendar date in the user's LOCAL timezone as `YYYY-MM-DD`.
 * Never uses `new Date().toISOString().slice(0, 10)` because that returns UTC
 * date, which disagrees with IST/PST near midnight.
 */
export function getTodayISODate(now: Date = new Date()): string {
  return formatISODate({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

/**
 * Converts a calendar date into a UTC epoch day index so subtraction
 * never suffers from Daylight Saving Time 23h/25h days.
 */
function toEpochDay(parts: CalendarDate): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

/**
 * Calculates whole calendar days from `fromDateStr` to `toDateStr`.
 * Positive when `toDateStr` is after `fromDateStr`, negative when earlier.
 * Returns `null` if either date is missing or invalid.
 */
export function diffCalendarDays(
  fromDateStr: string | null | undefined,
  toDateStr: string | null | undefined
): number | null {
  const from = parseISODate(fromDateStr);
  const to = parseISODate(toDateStr);
  if (!from || !to) return null;
  return toEpochDay(to) - toEpochDay(from);
}

/**
 * Adds whole calendar days to a `YYYY-MM-DD` date, returning `""` on invalid input.
 */
export function addDaysSafe(dateStr: string | null | undefined, days: number): string {
  const parts = parseISODate(dateStr);
  if (!parts || !Number.isFinite(days)) return "";
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + Math.trunc(days)));
  return formatISODate({
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  });
}

/**
 * Adds whole calendar months with month-end clamping (no JS Date overflow!).
 *
 * Examples:
 * - `addMonthsSafe("2026-01-31", 1)`  -> `"2026-02-28"` (NOT `"2026-03-03"`!)
 * - `addMonthsSafe("2028-01-31", 1)`  -> `"2028-02-29"` (leap year!)
 * - `addMonthsSafe("2024-02-29", 12)` -> `"2025-02-28"`
 * - `addMonthsSafe("2024-02-29", 48)` -> `"2028-02-29"`
 */
export function addMonthsSafe(dateStr: string | null | undefined, months: number): string {
  const parts = parseISODate(dateStr);
  if (!parts || !Number.isFinite(months)) return "";

  const wholeMonths = Math.trunc(months);
  if (wholeMonths === 0) return formatISODate(parts);

  const totalMonthsFromZero = parts.year * 12 + (parts.month - 1) + wholeMonths;
  const targetYear = Math.floor(totalMonthsFromZero / 12);
  const targetMonth = ((totalMonthsFromZero % 12) + 12) % 12 + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(parts.day, maxDay);

  if (targetYear < 1900 || targetYear > 2200) return "";
  return formatISODate({ year: targetYear, month: targetMonth, day: targetDay });
}

/** Adds whole calendar years with Feb 29 -> Feb 28 clamping on non-leap years. */
export function addYearsSafe(dateStr: string | null | undefined, years: number): string {
  if (!Number.isFinite(years)) return "";
  return addMonthsSafe(dateStr, Math.trunc(years) * 12);
}

/** Compares two ISO dates. Returns -1 if a < b, 0 if equal, 1 if a > b, null if invalid. */
export function compareISODates(a: string, b: string): number | null {
  const diff = diffCalendarDays(b, a);
  if (diff === null) return null;
  if (diff < 0) return -1;
  if (diff > 0) return 1;
  return 0;
}

/** Formats a real calendar date tuple safely if valid, else returns null. */
export function buildValidISODate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2200) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return formatISODate({ year, month, day });
}

/** Formats a local timestamp label for newly generated in-app notifications. */
export function formatLocalTimestamp(date: Date = new Date()): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dd = String(date.getDate()).padStart(2, "0");
  const mmm = months[date.getMonth()];
  const yyyy = date.getFullYear();
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${dd} ${mmm} ${yyyy}, ${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
}
