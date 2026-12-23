import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Clock, Eye, FileText, History, Pencil, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import type { ReturnStatus, WarrantyStatus } from "@/types/recipio";
import { formatDate } from "@/utils/format";
import { evaluateReturnWindow, evaluateWarranty } from "@/warranty/warrantyEngine";

export function WarrantyReturnsPage() {
  const {
    purchases,
    preferences,
    globalSearch,
    setSelectedPurchaseId,
    openPurchaseDrawer,
    downloadReceiptFile,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get("tab") === "returns" ? "returns" : "warranties";
  const initialStatus = searchParams.get("status") ?? "ALL";

  const [activeTab, setActiveTab] = useState<"warranties" | "returns">(initialTab);
  const [statusFilter, setStatusFilter] = useState<"ALL" | WarrantyStatus | ReturnStatus>(
    initialStatus as "ALL" | WarrantyStatus | ReturnStatus
  );

  useEffect(() => {
    const tab = searchParams.get("tab");
    const status = searchParams.get("status");
    if (tab || status) {
      if (tab === "warranties" || tab === "returns") setActiveTab(tab);
      if (status) setStatusFilter(status as "ALL" | WarrantyStatus | ReturnStatus);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const searchLower = globalSearch.trim().toLowerCase();

  const warrantyItems = useMemo(() => {
    return purchases
      .map((p) => ({ purchase: p, evalData: evaluateWarranty(p) }))
      .filter((entry) => entry.evalData.hasWarranty)
      .filter(({ purchase: p }) => {
        if (!searchLower) return true;
        return (
          p.productName.toLowerCase().includes(searchLower) ||
          p.vendor.toLowerCase().includes(searchLower) ||
          (p.warrantyProvider ?? "").toLowerCase().includes(searchLower)
        );
      })
      .map(({ purchase: p, evalData }) => ({
        purchase: p,
        status: evalData.status,
        daysLeft: evalData.daysRemaining,
        daysOverdue: evalData.daysOverdue,
        elapsedPct: evalData.elapsedPct,
        label: evalData.label,
      }))
      .sort((a, b) => {
        const rank = (s: WarrantyStatus) =>
          s === "expiring_soon" ? 0 : s === "active" ? 1 : 2;
        if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
        return a.status === "expired" ? a.daysOverdue - b.daysOverdue : a.daysLeft - b.daysLeft;
      });
  }, [purchases, searchLower]);

  const returnItems = useMemo(() => {
    return purchases
      .map((p) => ({ purchase: p, evalData: evaluateReturnWindow(p) }))
      .filter((entry) => entry.evalData.hasReturnWindow)
      .filter(({ purchase: p }) => {
        if (!searchLower) return true;
        return (
          p.productName.toLowerCase().includes(searchLower) ||
          p.vendor.toLowerCase().includes(searchLower)
        );
      })
      .map(({ purchase: p, evalData }) => ({
        purchase: p,
        status: evalData.status,
        daysLeft: evalData.daysRemaining,
        label: evalData.label,
      }))
      .sort((a, b) => {
        const rank = (s: ReturnStatus) =>
          s === "closing_soon" ? 0 : s === "open" ? 1 : 2;
        if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
        return a.daysLeft - b.daysLeft;
      });
  }, [purchases, searchLower]);

  const metrics = useMemo(() => {
    const evalWarranties = purchases
      .map((p) => evaluateWarranty(p))
      .filter((w) => w.hasWarranty);
    const active = evalWarranties.filter((w) => w.isActive).length;
    const expiringSoon = evalWarranties.filter((w) => w.status === "expiring_soon").length;
    const expired = evalWarranties.filter((w) => w.isExpired).length;
    const activeReturns = purchases.filter((p) => evaluateReturnWindow(p).isEligible).length;

    return { active, expiringSoon, expired, activeReturns };
  }, [purchases]);

  const filteredWarranties = useMemo(() => {
    if (statusFilter === "ALL") return warrantyItems;
    return warrantyItems.filter((w) => w.status === statusFilter);
  }, [warrantyItems, statusFilter]);

  const filteredReturns = useMemo(() => {
    if (statusFilter === "ALL") return returnItems;
    return returnItems.filter((r) => r.status === statusFilter);
  }, [returnItems, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section>
        <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
          Warranty &amp; Returns
        </h1>
        <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
          Keep track of every product&apos;s protection and return eligibility.
        </p>
      </section>

      {/* 4 Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Active Warranties
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {metrics.active}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <ShieldCheck size={20} />
          </span>
        </Card>

        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">Expiring Soon</p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {metrics.expiringSoon}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#0b1215] text-[#00b571] dark:bg-[#00b571] dark:text-[#0b1215]">
            <Clock size={20} />
          </span>
        </Card>

        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Expired Warranties
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {metrics.expired}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)]">
            <History size={20} />
          </span>
        </Card>

        <Card className="flex items-center justify-between p-5">
          <div>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Active Return Windows
            </p>
            <p className="mt-1 text-[24px] font-normal tabular-nums text-[var(--text-primary)]">
              {metrics.activeReturns}
            </p>
          </div>
          <span className="flex size-10 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <RotateCcw size={20} />
          </span>
        </Card>
      </section>

      {/* Tabs & Status Filter */}
      <section className="space-y-5">
        <div className="flex flex-col gap-3 border-b border-[var(--border-default)] sm:flex-row sm:items-center sm:justify-between">
          <div role="tablist" aria-label="Protection view tabs" className="flex items-center gap-6">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "warranties"}
              onClick={() => {
                setActiveTab("warranties");
                setStatusFilter("ALL");
              }}
              className={cn(
                "border-b-2 pb-3 text-[14px] font-medium transition-colors",
                activeTab === "warranties"
                  ? "border-[#00b571] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Warranties ({warrantyItems.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "returns"}
              onClick={() => {
                setActiveTab("returns");
                setStatusFilter("ALL");
              }}
              className={cn(
                "border-b-2 pb-3 text-[14px] font-medium transition-colors",
                activeTab === "returns"
                  ? "border-[#00b571] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Returns ({returnItems.length})
            </button>
          </div>

          <div className="pb-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-8 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
            >
              <option value="ALL">All Statuses</option>
              {activeTab === "warranties" ? (
                <>
                  <option value="active">Active</option>
                  <option value="expiring_soon">Expiring Soon</option>
                  <option value="expired">Expired</option>
                </>
              ) : (
                <>
                  <option value="open">Return Open</option>
                  <option value="closing_soon">Closing Soon</option>
                  <option value="closed">Closed</option>
                </>
              )}
            </select>
          </div>
        </div>

        {/* Tab Panel */}
        {activeTab === "warranties" ? (
          filteredWarranties.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck size={22} />}
              title="No warranty records match"
              description="Try changing your status filter or add warranty details to a purchase."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]">
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Product
                      </th>
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Vendor
                      </th>
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Duration
                      </th>
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Expiry Date
                      </th>
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Coverage Progress
                      </th>
                      <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                        Status
                      </th>
                      <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-divider)]">
                    {filteredWarranties.map(({ purchase, status, elapsedPct, label }) => (
                      <tr key={purchase.id} className="hover:bg-[var(--bg-subtle)]/60">
                        <td className="px-5 py-4">
                          <p className="text-[14px] font-medium text-[var(--text-primary)]">
                            {purchase.productName}
                          </p>
                          {purchase.warrantyProvider && (
                            <p className="text-[12px] text-[var(--text-muted)]">
                              {purchase.warrantyProvider}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-4 text-[14px] text-[var(--text-secondary)]">
                          {purchase.vendor}
                        </td>
                        <td className="px-5 py-4 text-[14px] text-[var(--text-primary)]">
                          {purchase.warrantyDurationMonths > 0
                            ? `${purchase.warrantyDurationMonths} Months`
                            : "Custom expiry"}
                        </td>
                        <td className="px-5 py-4 text-[14px] tabular-nums text-[var(--text-primary)]">
                          {formatDate(purchase.warrantyExpiryDate, preferences.dateFormat)}
                        </td>
                        <td className="px-5 py-4 min-w-[170px]">
                          <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-[var(--text-primary)]">
                            <span>{label}</span>
                            <span>{elapsedPct}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-divider)]">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                status === "expiring_soon"
                                  ? "bg-[#0b1215] dark:bg-[#00b571]"
                                  : status === "expired"
                                  ? "bg-[#36454f]"
                                  : "bg-[#00b571]"
                              )}
                              style={{ width: `${elapsedPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={status} />
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setSelectedPurchaseId(purchase.id)}
                            >
                              <Eye size={13} />
                              Details
                            </Button>
                            <button
                              type="button"
                              onClick={() => openPurchaseDrawer(purchase.id, "edit")}
                              aria-label={`Edit warranty for ${purchase.productName}`}
                              className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadReceiptFile(purchase)}
                              aria-label={`View invoice for ${purchase.productName}`}
                              className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            >
                              <FileText size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )
        ) : filteredReturns.length === 0 ? (
          <EmptyState
            icon={<RotateCcw size={22} />}
            title="No return windows match"
            description="No purchases match your active return window filter."
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left">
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
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Return Deadline
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Remaining Window
                    </th>
                    <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                      Status
                    </th>
                    <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-divider)]">
                  {filteredReturns.map(({ purchase, status, daysLeft }) => (
                    <tr key={purchase.id} className="hover:bg-[var(--bg-subtle)]/60">
                      <td className="px-5 py-4 text-[14px] font-medium text-[var(--text-primary)]">
                        {purchase.productName}
                      </td>
                      <td className="px-5 py-4 text-[14px] text-[var(--text-secondary)]">
                        {purchase.vendor}
                      </td>
                      <td className="px-5 py-4 text-[14px] tabular-nums text-[var(--text-secondary)]">
                        {formatDate(purchase.purchaseDate, preferences.dateFormat)}
                      </td>
                      <td className="px-5 py-4 text-[14px] tabular-nums text-[var(--text-primary)]">
                        {formatDate(purchase.returnDeadline, preferences.dateFormat)}
                      </td>
                      <td className="px-5 py-4 text-[13px] font-medium text-[var(--text-primary)]">
                        {status === "closed"
                          ? "Window closed"
                          : daysLeft === 1
                          ? "Closes tomorrow"
                          : daysLeft === 0
                          ? "Closes today"
                          : `${daysLeft} days left`}
                      </td>
                      <td className="px-5 py-4">
                        <StatusBadge status={status} />
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedPurchaseId(purchase.id)}
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}
