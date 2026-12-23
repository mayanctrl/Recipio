/**
 * Pure Analytics & Dashboard Statistics Service.
 *
 * Computes every KPI, chart series, category breakdown, vendor summary,
 * and deadline queue strictly from locally stored `Purchase[]` records.
 * Handles empty datasets safely with zero division / undefined guards.
 */

import type { Purchase } from "@/types/recipio";
import { getTodayISODate } from "@/utils/dateUtils";
import { evaluateReturnWindow, evaluateWarranty } from "@/warranty/warrantyEngine";

export const CATEGORY_COLORS: Record<string, string> = {
  Electronics: "#1a472a",
  Appliances: "#00b571",
  Furniture: "#228b22",
  Accessories: "#36454f",
  Software: "#046307",
  Others: "#c0c0c0",
};

export interface DashboardMetrics {
  totalReceipts: number;
  addedThisMonth: number;
  totalSpend: number;
  categoriesCount: number;
  activeCount: number;
  protectedValue: number;
  expiringSoonCount: number;
}

export function computeDashboardMetrics(
  purchases: Purchase[],
  referenceDate: string = getTodayISODate()
): DashboardMetrics {
  const monthPrefix = referenceDate.slice(0, 7);
  const addedThisMonth = purchases.filter((p) => p.purchaseDate.startsWith(monthPrefix)).length;
  const totalSpend = purchases.reduce((sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0), 0);
  const categoriesCount = new Set(purchases.map((p) => p.category)).size;

  const activeWarranties = purchases.filter((p) => evaluateWarranty(p, referenceDate).isActive);
  const protectedValue = activeWarranties.reduce(
    (sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0),
    0
  );
  const expiringSoonCount = purchases.filter(
    (p) => evaluateWarranty(p, referenceDate).status === "expiring_soon"
  ).length;

  return {
    totalReceipts: purchases.length,
    addedThisMonth,
    totalSpend,
    categoriesCount,
    activeCount: activeWarranties.length,
    protectedValue,
    expiringSoonCount,
  };
}

export interface UpcomingDeadlineItem {
  id: string;
  purchaseId: string;
  productName: string;
  category: Purchase["category"];
  type: "Warranty Expiry" | "Return Window";
  daysLeft: number;
  urgent: boolean;
  badgeText: string;
}

export function computeUpcomingDeadlines(
  purchases: Purchase[],
  referenceDate: string = getTodayISODate(),
  maxItems = 4
): UpcomingDeadlineItem[] {
  const items: UpcomingDeadlineItem[] = [];

  for (const p of purchases) {
    const w = evaluateWarranty(p, referenceDate);
    if (w.isActive && w.daysRemaining <= 30) {
      items.push({
        id: `${p.id}-w`,
        purchaseId: p.id,
        productName: p.productName,
        category: p.category,
        type: "Warranty Expiry",
        daysLeft: w.daysRemaining,
        urgent: w.daysRemaining <= 7,
        badgeText: w.daysRemaining === 1 ? "1 day left" : `${w.daysRemaining} days left`,
      });
    }

    const r = evaluateReturnWindow(p, referenceDate);
    if (r.isEligible) {
      items.push({
        id: `${p.id}-r`,
        purchaseId: p.id,
        productName: p.productName,
        category: p.category,
        type: "Return Window",
        daysLeft: r.daysRemaining,
        urgent: r.daysRemaining <= 2,
        badgeText:
          r.daysRemaining === 0
            ? "Closes today"
            : r.daysRemaining === 1
            ? "Closes tomorrow"
            : `${r.daysRemaining} days left`,
      });
    }
  }

  return items.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, maxItems);
}

export interface AnalyticsSummary {
  totalSpending: number;
  totalPurchases: number;
  avgPurchase: number;
  protectedSpending: number;
  protectedPct: string;
  mostExpensive?: Purchase;
  topCat: string;
  topCatCount: number;
  withoutWarrantyCount: number;
  expiredCount: number;
  categoryDistribution: Array<{ name: string; value: number; pct: number; color: string }>;
  topVendors: Array<{ vendor: string; amount: number; count: number; pct: number }>;
}

export function computeAnalyticsSummary(
  filteredPurchases: Purchase[],
  allPurchases: Purchase[],
  referenceDate: string = getTodayISODate()
): AnalyticsSummary {
  const totalSpending = filteredPurchases.reduce(
    (sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0),
    0
  );
  const totalPurchases = filteredPurchases.length;
  const avgPurchase = totalPurchases > 0 ? Math.round(totalSpending / totalPurchases) : 0;

  const protectedSpending = filteredPurchases
    .filter((p) => evaluateWarranty(p, referenceDate).isActive)
    .reduce((sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0), 0);

  const protectedPct =
    totalSpending > 0 ? ((protectedSpending / totalSpending) * 100).toFixed(1) : "0.0";

  const mostExpensive =
    filteredPurchases.length > 0
      ? filteredPurchases.reduce((max, p) => (p.amount > max.amount ? p : max), filteredPurchases[0])
      : undefined;

  const catCounts = new Map<string, number>();
  const catTotals = new Map<string, number>();
  const vendorTotals = new Map<string, { amount: number; count: number }>();

  for (const p of filteredPurchases) {
    catCounts.set(p.category, (catCounts.get(p.category) ?? 0) + 1);
    catTotals.set(p.category, (catTotals.get(p.category) ?? 0) + p.amount);
    const prevVendor = vendorTotals.get(p.vendor) ?? { amount: 0, count: 0 };
    vendorTotals.set(p.vendor, {
      amount: prevVendor.amount + p.amount,
      count: prevVendor.count + 1,
    });
  }

  let topCat = "—";
  let topCatCount = 0;
  for (const [cat, count] of catCounts.entries()) {
    if (count > topCatCount) {
      topCat = cat;
      topCatCount = count;
    }
  }

  const withoutWarrantyCount = allPurchases.filter(
    (p) => !evaluateWarranty(p, referenceDate).hasWarranty
  ).length;
  const expiredCount = allPurchases.filter(
    (p) => evaluateWarranty(p, referenceDate).isExpired
  ).length;

  const categoryDistribution = Array.from(catTotals.entries())
    .map(([name, value]) => ({
      name,
      value,
      pct: totalSpending > 0 ? Math.round((value / totalSpending) * 100) : 0,
      color: CATEGORY_COLORS[name] ?? "#c0c0c0",
    }))
    .sort((a, b) => b.value - a.value);

  const topVendors = Array.from(vendorTotals.entries())
    .map(([vendor, data]) => ({
      vendor,
      amount: data.amount,
      count: data.count,
      pct: totalSpending > 0 ? Math.round((data.amount / totalSpending) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  return {
    totalSpending,
    totalPurchases,
    avgPurchase,
    protectedSpending,
    protectedPct,
    mostExpensive,
    topCat,
    topCatCount,
    withoutWarrantyCount,
    expiredCount,
    categoryDistribution,
    topVendors,
  };
}
