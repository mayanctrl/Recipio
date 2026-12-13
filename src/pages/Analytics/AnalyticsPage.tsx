import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/common/Card";
import { EmptyState } from "@/components/common/EmptyState";
import { useApp } from "@/context/AppContext";
import {
  buildSpendingSeries,
  filterPurchasesByRange,
  formatCurrency,
  getWarrantyStatus,
} from "@/utils/format";

type RangeFilter = "7d" | "30d" | "6m" | "1y" | "custom";

const CATEGORY_COLORS: Record<string, string> = {
  Electronics: "#1a472a",
  Appliances: "#00b571",
  Furniture: "#228b22",
  Accessories: "#36454f",
  Software: "#046307",
  Others: "#c0c0c0",
};

export function AnalyticsPage() {
  const { purchases, preferences, setSelectedPurchaseId } = useApp();
  const navigate = useNavigate();

  const [range, setRange] = useState<RangeFilter>("6m");
  const [customStart, setCustomStart] = useState("2026-07-01");
  const [customEnd, setCustomEnd] = useState("2026-12-31");

  const filteredPurchases = useMemo(
    () => filterPurchasesByRange(purchases, range, customStart, customEnd),
    [purchases, range, customStart, customEnd]
  );

  const summary = useMemo(() => {
    const totalSpending = filteredPurchases.reduce((sum, p) => sum + p.amount, 0);
    const totalPurchases = filteredPurchases.length;
    const avgPurchase = totalPurchases > 0 ? Math.round(totalSpending / totalPurchases) : 0;
    const protectedSpending = filteredPurchases
      .filter((p) => {
        const s = getWarrantyStatus(p);
        return s === "active" || s === "expiring_soon";
      })
      .reduce((sum, p) => sum + p.amount, 0);
    const protectedPct =
      totalSpending > 0 ? ((protectedSpending / totalSpending) * 100).toFixed(1) : "0.0";

    const mostExpensive =
      filteredPurchases.length > 0
        ? filteredPurchases.reduce(
            (max, p) => (p.amount > max.amount ? p : max),
            filteredPurchases[0]
          )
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

    const withoutWarrantyCount = purchases.filter((p) => p.warrantyDurationMonths === 0).length;
    const expiredCount = purchases.filter((p) => getWarrantyStatus(p) === "expired").length;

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
  }, [filteredPurchases, purchases]);

  const barSeries = useMemo(
    () => buildSpendingSeries(purchases, range, customStart, customEnd),
    [purchases, range, customStart, customEnd]
  );

  const peakBar = useMemo(
    () => barSeries.reduce((m, r) => (r.amount > m.amount ? r : m), barSeries[0]),
    [barSeries]
  );

  const rangeLabel =
    range === "7d"
      ? "Last 7 days"
      : range === "30d"
      ? "Last 30 days"
      : range === "1y"
      ? "This year"
      : range === "custom"
      ? "Custom range"
      : "Last 6 months";

  return (
    <div className="space-y-6">
      {/* Header + Time Filter */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
            Purchase Analytics
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Understand your purchase history and spending patterns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select analytics time range"
            value={range}
            onChange={(e) => setRange(e.target.value as RangeFilter)}
            className="h-9 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-medium text-[var(--text-primary)]"
          >
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="6m">Last 6 Months</option>
            <option value="1y">This Year</option>
            <option value="custom">Custom Range</option>
          </select>

          {range === "custom" && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-primary)]"
              />
              <span className="text-[12px] text-[var(--text-secondary)]">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-primary)]"
              />
            </div>
          )}
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">Total Spending</p>
          <p className="text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
            {formatCurrency(summary.totalSpending, preferences.currency)}
          </p>
          <p className="text-[12px] font-medium text-[#046307] dark:text-[#34d399]">{rangeLabel}</p>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">Total Purchases</p>
          <p className="text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
            {summary.totalPurchases}
          </p>
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">Verified receipts</p>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Average Purchase Value
          </p>
          <p className="text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
            {formatCurrency(summary.avgPurchase, preferences.currency)}
          </p>
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">Per transaction</p>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Active Warranty Value
          </p>
          <p className="text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
            {formatCurrency(summary.protectedSpending, preferences.currency)}
          </p>
          <p className="text-[12px] font-medium tabular-nums text-[#046307] dark:text-[#34d399]">
            {summary.protectedPct}% of total spend
          </p>
        </Card>
      </section>

      {/* Charts Row */}
      {filteredPurchases.length === 0 ? (
        <EmptyState
          icon={<BarChart3 size={22} />}
          title="No purchases in this date range"
          description="Try selecting a wider period or reset to Last 6 Months to view your spending trends."
          actionLabel="Show Last 6 Months"
          onAction={() => setRange("6m")}
        />
      ) : (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Monthly Spending Bar Chart */}
          <Card className="flex flex-col justify-between p-6 lg:col-span-7">
            <div>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">Spending Trend</h2>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Expenditure breakdown by period ({preferences.currency})
              </p>
            </div>

            <div className="mt-6 h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barSeries} margin={{ top: 14, right: 8, left: -12, bottom: 0 }}>
                  <XAxis
                    dataKey="month"
                    axisLine={{ stroke: "var(--border-header)" }}
                    tickLine={false}
                    tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    tickFormatter={(v) => formatCurrency(Number(v), preferences.currency, true)}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(0, 181, 113, 0.08)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as {
                        month: string;
                        fullMonth?: string;
                        amount: number;
                      };
                      return (
                        <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 shadow-md">
                          <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                            {row.fullMonth || row.month}
                          </p>
                          <p className="text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatCurrency(row.amount, preferences.currency)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={42}>
                    {barSeries.map((entry, idx) => {
                      const isPeak = entry.month === peakBar.month && entry.amount > 0;
                      const isLatest = idx === barSeries.length - 1;
                      return (
                        <Cell
                          key={entry.month}
                          fill={
                            isLatest
                              ? "#00b571"
                              : isPeak
                              ? "#1a472a"
                              : "var(--chart-bar-muted)"
                          }
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Category Distribution Donut Chart */}
          <Card className="flex flex-col justify-between p-6 lg:col-span-5">
            <div>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                Category Distribution
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Share of spending across categories
              </p>
            </div>

            <div className="my-3 h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={summary.categoryDistribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={54}
                    outerRadius={82}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {summary.categoryDistribution.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as { name: string; value: number; pct: number };
                      return (
                        <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 shadow-md">
                          <p className="text-[12px] font-medium text-[var(--text-primary)]">
                            {row.name} ({row.pct}%)
                          </p>
                          <p className="text-[12px] tabular-nums text-[var(--text-secondary)]">
                            {formatCurrency(row.value, preferences.currency)}
                          </p>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[var(--border-divider)] pt-3">
              {summary.categoryDistribution.map((cat) => (
                <div key={cat.name} className="flex items-center justify-between text-[12px] font-medium">
                  <span className="flex items-center gap-2 text-[var(--text-primary)] truncate">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span className="tabular-nums text-[var(--text-primary)]">{cat.pct}%</span>
                </div>
              ))}
            </div>
          </Card>
        </section>
      )}

      {/* Top Vendors Breakdown */}
      {summary.topVendors.length > 0 && (
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">Top Vendors</h2>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Where most of your spending is concentrated in {rangeLabel.toLowerCase()}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {summary.topVendors.map((v) => (
              <div
                key={v.vendor}
                className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 space-y-2"
              >
                <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                  {v.vendor}
                </p>
                <p className="text-[18px] font-medium tabular-nums text-[var(--text-primary)]">
                  {formatCurrency(v.amount, preferences.currency)}
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-divider)]">
                  <div
                    className="h-full rounded-full bg-[#00b571]"
                    style={{ width: `${Math.max(6, v.pct)}%` }}
                  />
                </div>
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {v.count} receipt{v.count === 1 ? "" : "s"} • {v.pct}% of spend
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Bottom 4 Insight Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Most Expensive Purchase
          </p>
          <button
            type="button"
            onClick={() => summary.mostExpensive && setSelectedPurchaseId(summary.mostExpensive.id)}
            className="block truncate text-left text-[16px] font-medium text-[var(--text-primary)] hover:underline"
          >
            {summary.mostExpensive?.productName ?? "—"}
          </button>
          <p className="text-[12px] font-medium tabular-nums text-[#046307] dark:text-[#34d399]">
            {summary.mostExpensive
              ? formatCurrency(summary.mostExpensive.amount, preferences.currency)
              : "—"}
          </p>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Most Purchased Category
          </p>
          <p className="text-[16px] font-medium text-[var(--text-primary)]">{summary.topCat}</p>
          <p className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)]">
            {summary.topCatCount} receipts
          </p>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Without Warranty Info
          </p>
          <p className="text-[16px] font-medium tabular-nums text-[var(--text-primary)]">
            {summary.withoutWarrantyCount} Products
          </p>
          <button
            type="button"
            onClick={() => navigate("/vault?warranty=none")}
            className="text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
          >
            Review items →
          </button>
        </Card>

        <Card className="space-y-1.5 p-5">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Expired Warranties
          </p>
          <p className="text-[16px] font-medium tabular-nums text-[var(--text-primary)]">
            {summary.expiredCount} Products
          </p>
          <button
            type="button"
            onClick={() => navigate("/warranty?tab=warranties&status=expired")}
            className="text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
          >
            View history →
          </button>
        </Card>
      </section>
    </div>
  );
}
