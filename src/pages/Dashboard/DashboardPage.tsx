import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Clock,
  FilePlus2,
  Plus,
  PlusCircle,
  ReceiptText,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AddPurchaseModal } from "@/components/common/AddPurchaseModal";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { CategoryIcon } from "@/components/common/CategoryIcon";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import {
  buildSpendingSeries,
  DEMO_REFERENCE_DATE,
  formatCurrency,
  formatDate,
  getReturnDaysLeft,
  getReturnStatus,
  getWarrantyDaysLeft,
  getWarrantyStatus,
} from "@/utils/format";

type ChartRange = "6m" | "1y" | "30d";

export function DashboardPage() {
  const { purchases, profile, preferences, globalSearch, setSelectedPurchaseId } = useApp();
  const navigate = useNavigate();
  const [chartRange, setChartRange] = useState<ChartRange>("6m");
  const [addModalOpen, setAddModalOpen] = useState(false);

  const firstName = profile.fullName.split(" ")[0] || "Mayan";

  const stats = useMemo(() => {
    const totalReceipts = purchases.length;
    const currentMonthPrefix = DEMO_REFERENCE_DATE.slice(0, 7);
    const addedThisMonth = purchases.filter((p) =>
      p.purchaseDate.startsWith(currentMonthPrefix)
    ).length;
    const totalSpend = purchases.reduce((acc, p) => acc + p.amount, 0);
    const categoriesCount = new Set(purchases.map((p) => p.category)).size;
    const activeWarranties = purchases.filter((p) => {
      const s = getWarrantyStatus(p);
      return s === "active" || s === "expiring_soon";
    });
    const protectedValue = activeWarranties.reduce((acc, p) => acc + p.amount, 0);
    const expiringSoonCount = purchases.filter((p) => getWarrantyStatus(p) === "expiring_soon").length;

    return {
      totalReceipts,
      addedThisMonth,
      totalSpend,
      categoriesCount,
      activeCount: activeWarranties.length,
      protectedValue,
      expiringSoonCount,
    };
  }, [purchases]);

  const upcomingDeadlines = useMemo(() => {
    const items: Array<{
      id: string;
      purchaseId: string;
      productName: string;
      category: (typeof purchases)[number]["category"];
      type: "Warranty Expiry" | "Return Window";
      daysLeft: number;
      urgent: boolean;
      badgeText: string;
    }> = [];

    for (const p of purchases) {
      const wStatus = getWarrantyStatus(p);
      if (wStatus === "expiring_soon" || wStatus === "active") {
        const d = getWarrantyDaysLeft(p);
        if (d <= 30) {
          items.push({
            id: `${p.id}-w`,
            purchaseId: p.id,
            productName: p.productName,
            category: p.category,
            type: "Warranty Expiry",
            daysLeft: d,
            urgent: d <= 7,
            badgeText: `${d} days left`,
          });
        }
      }
      const rStatus = getReturnStatus(p);
      if (rStatus === "open" || rStatus === "closing_soon") {
        const rd = getReturnDaysLeft(p);
        items.push({
          id: `${p.id}-r`,
          purchaseId: p.id,
          productName: p.productName,
          category: p.category,
          type: "Return Window",
          daysLeft: rd,
          urgent: rd <= 2,
          badgeText: rd === 1 ? "Closes tomorrow" : rd === 0 ? "Closes today" : `${rd} days left`,
        });
      }
    }

    return items.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
  }, [purchases]);

  const chartData = useMemo(() => {
    return buildSpendingSeries(purchases, chartRange);
  }, [purchases, chartRange]);

  const peakPoint = useMemo(() => {
    return chartData.reduce((max, item) => (item.amount > max.amount ? item : max), chartData[0]);
  }, [chartData]);

  const recentPurchases = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const filtered = q
      ? purchases.filter(
          (p) =>
            p.productName.toLowerCase().includes(q) ||
            p.vendor.toLowerCase().includes(q) ||
            p.invoiceNumber.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
        )
      : purchases;
    return [...filtered]
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate))
      .slice(0, 5);
  }, [purchases, globalSearch]);

  return (
    <div className="space-y-7">
      {/* Welcome Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
            Good morning, {firstName}.
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Here&apos;s what&apos;s happening with your purchases.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={() => navigate("/scanner")}>
          <Plus size={18} />
          Add Receipt
        </Button>
      </section>

      {/* 4 KPI Summary Cards */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Total Receipts</p>
              <p className="mt-1.5 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
                {stats.totalReceipts}
              </p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
              <ReceiptText size={20} />
            </span>
          </div>
          <p className="mt-4 text-[12px] font-medium text-[#046307] dark:text-[#34d399]">
            {stats.addedThisMonth > 0
              ? `+${stats.addedThisMonth} added this month`
              : "No receipts added this month"}
          </p>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Total Purchases</p>
              <p className="mt-1.5 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
                {formatCurrency(stats.totalSpend, preferences.currency)}
              </p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
              <Wallet size={20} />
            </span>
          </div>
          <p className="mt-4 text-[12px] font-medium text-[var(--text-secondary)]">
            Across {stats.categoriesCount} categories
          </p>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                Active Warranties
              </p>
              <p className="mt-1.5 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
                {stats.activeCount}
              </p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
              <ShieldCheck size={20} />
            </span>
          </div>
          <p className="mt-4 text-[12px] font-medium tabular-nums text-[#046307] dark:text-[#34d399]">
            {formatCurrency(stats.protectedValue, preferences.currency)} protected
          </p>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">Expiring Soon</p>
              <p className="mt-1.5 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
                {stats.expiringSoonCount}
              </p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#0b1215] text-[#00b571] dark:bg-[#00b571] dark:text-[#0b1215]">
              <Clock size={20} />
            </span>
          </div>
          <p className="mt-4 text-[12px] font-medium text-[var(--text-secondary)]">
            Action needed within 14 days
          </p>
        </Card>
      </section>

      {/* Deadlines + Quick Actions & Monthly Spending Chart */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Upcoming Deadlines & Quick Actions */}
        <Card className="flex flex-col justify-between p-6 lg:col-span-5">
          <div>
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-divider)] pb-4">
              <div>
                <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                  Upcoming Deadlines
                </h2>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Warranty &amp; return windows closing soon
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/warranty")}
                className="shrink-0 text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
              >
                View all
              </button>
            </div>

            <div className="divide-y divide-[var(--border-divider)]">
              {upcomingDeadlines.length === 0 ? (
                <p className="py-6 text-[13px] text-[var(--text-secondary)]">
                  No urgent deadlines in the next 30 days.
                </p>
              ) : (
                upcomingDeadlines.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedPurchaseId(item.purchaseId)}
                    className="flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)] rounded-[8px] px-1 -mx-1"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CategoryIcon
                        productName={item.productName}
                        category={item.category}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                          {item.productName}
                        </p>
                        <p className="text-[12px] text-[var(--text-secondary)]">{item.type}</p>
                      </div>
                    </div>
                    <StatusBadge
                      status={item.urgent ? "expiring_soon" : "active"}
                      label={item.badgeText}
                      className="shrink-0"
                    />
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-[var(--border-divider)] pt-4">
            <p className="mb-3 text-[12px] font-medium text-[var(--text-secondary)]">Quick Actions</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => navigate("/scanner")}
                className="btn-press flex items-center justify-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[#00b571] hover:bg-[var(--bg-subtle)]"
              >
                <FilePlus2 size={16} className="text-[#1a472a] dark:text-[#34d399]" />
                Upload Receipt
              </button>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="btn-press flex items-center justify-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[#00b571] hover:bg-[var(--bg-subtle)]"
              >
                <PlusCircle size={16} className="text-[#1a472a] dark:text-[#34d399]" />
                Add Purchase
              </button>
              <button
                type="button"
                onClick={() => navigate("/warranty")}
                className="btn-press flex items-center justify-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[#00b571] hover:bg-[var(--bg-subtle)]"
              >
                <ShieldCheck size={16} className="text-[#1a472a] dark:text-[#34d399]" />
                View Warranties
              </button>
            </div>
          </div>
        </Card>

        {/* Purchase Overview Chart */}
        <Card className="flex flex-col justify-between p-6 lg:col-span-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                Purchase Overview
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Monthly spending trend across verified receipts
              </p>
            </div>
            <select
              aria-label="Select spending period"
              value={chartRange}
              onChange={(e) => setChartRange(e.target.value as ChartRange)}
              className="h-8 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
            >
              <option value="6m">Last 6 Months</option>
              <option value="1y">This Year</option>
              <option value="30d">Last 30 Days</option>
            </select>
          </div>

          <div className="mt-5 h-[235px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 14, right: 8, left: -12, bottom: 0 }}>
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
                    const row = payload[0].payload as { fullMonth: string; amount: number };
                    return (
                      <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 shadow-md">
                        <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {row.fullMonth}
                        </p>
                        <p className="text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatCurrency(row.amount, preferences.currency)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  {chartData.map((entry, idx) => {
                    const isPeak = entry.month === peakPoint.month;
                    const isLatest = idx === chartData.length - 1;
                    const fill = isLatest
                      ? "#00b571"
                      : isPeak
                      ? "#1a472a"
                      : "var(--chart-bar-muted)";
                    return <Cell key={entry.month} fill={fill} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 flex flex-col gap-2 border-t border-[var(--border-divider)] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-[var(--text-secondary)]">
              Highest spending period:{" "}
              <span className="font-medium text-[var(--text-primary)] tabular-nums">
                {peakPoint.fullMonth} ({formatCurrency(peakPoint.amount, preferences.currency)})
              </span>
            </p>
            <button
              type="button"
              onClick={() => navigate("/analytics")}
              className="text-left text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
            >
              Full Analytics →
            </button>
          </div>
        </Card>
      </section>

      {/* Recent Purchases Table */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[20px] font-normal text-[var(--text-primary)]">Recent Purchases</h2>
            <p className="mt-0.5 text-[14px] text-[var(--text-secondary)]">
              Latest receipts synced to your vault
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate("/vault")}>
            View All
          </Button>
        </div>

        {recentPurchases.length === 0 ? (
          <EmptyState
            icon={<ReceiptText size={22} />}
            title="No matching purchases"
            description="Try clearing your search filter or scan a new receipt to add it to your vault."
            actionLabel="Scan Receipt"
            onAction={() => navigate("/scanner")}
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]">
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Product
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Vendor
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Purchase Date
                    </th>
                    <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                      Amount
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Warranty Status
                    </th>
                    <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-divider)]">
                  {recentPurchases.map((p) => {
                    const status = getWarrantyStatus(p);
                    return (
                      <tr
                        key={p.id}
                        className="transition-colors hover:bg-[var(--bg-subtle)]/60"
                      >
                        <td className="px-5 py-4 text-[14px] font-medium text-[var(--text-primary)]">
                          {p.productName}
                        </td>
                        <td className="px-5 py-4 text-[14px] text-[var(--text-secondary)]">
                          {p.vendor}
                        </td>
                        <td className="px-5 py-4 text-[14px] tabular-nums text-[var(--text-secondary)]">
                          {formatDate(p.purchaseDate, preferences.dateFormat)}
                        </td>
                        <td className="px-5 py-4 text-right text-[14px] font-medium tabular-nums text-[var(--text-primary)]">
                          {formatCurrency(p.amount, preferences.currency)}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={status} />
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPurchaseId(p.id)}
                            className="text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <AddPurchaseModal open={addModalOpen} onOpenChange={setAddModalOpen} />
    </div>
  );
}
