import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  Download,
  Eye,
  FileSpreadsheet,
  LayoutGrid,
  List,
  MoreVertical,
  PackageCheck,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { AddPurchaseModal } from "@/components/common/AddPurchaseModal";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { CategoryIcon } from "@/components/common/CategoryIcon";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import type { Purchase, PurchaseCategory, WarrantyStatus } from "@/types/recipio";
import { formatCurrency, formatDate, getReturnStatus, getWarrantyStatus } from "@/utils/format";

type SortKey = "newest" | "oldest" | "amount_desc" | "amount_asc";

const CATEGORIES: Array<"ALL" | PurchaseCategory> = [
  "ALL",
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
];

const VALID_WARRANTY_FILTERS = new Set(["ALL", "active", "expiring_soon", "expired", "none"]);

export function ReceiptVaultPage() {
  const {
    purchases,
    preferences,
    globalSearch,
    setGlobalSearch,
    setSelectedPurchaseId,
    openPurchaseDrawer,
    deletePurchase,
    deletePurchasesBulk,
    exportPurchasesCsv,
    downloadReceiptFile,
  } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialWarranty = searchParams.get("warranty");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | PurchaseCategory>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | WarrantyStatus>(
    initialWarranty && VALID_WARRANTY_FILTERS.has(initialWarranty)
      ? (initialWarranty as WarrantyStatus)
      : "ALL"
  );
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [showFilterRow, setShowFilterRow] = useState(true);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Purchase | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  useEffect(() => {
    const w = searchParams.get("warranty");
    if (w && VALID_WARRANTY_FILTERS.has(w)) {
      setStatusFilter(w as "ALL" | WarrantyStatus);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const paymentMethods = useMemo(() => {
    const set = new Set<string>();
    for (const p of purchases) {
      if (p.paymentMethod?.trim()) set.add(p.paymentMethod.trim());
    }
    return Array.from(set).sort();
  }, [purchases]);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = purchases.filter((p) => {
      if (categoryFilter !== "ALL" && p.category !== categoryFilter) return false;
      const wStatus = getWarrantyStatus(p);
      if (statusFilter !== "ALL" && wStatus !== statusFilter) return false;
      if (paymentFilter !== "ALL" && (p.paymentMethod ?? "") !== paymentFilter) return false;
      if (q) {
        const hit =
          p.productName.toLowerCase().includes(q) ||
          p.vendor.toLowerCase().includes(q) ||
          p.invoiceNumber.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "newest") return b.purchaseDate.localeCompare(a.purchaseDate);
      if (sortBy === "oldest") return a.purchaseDate.localeCompare(b.purchaseDate);
      if (sortBy === "amount_desc") return b.amount - a.amount;
      return a.amount - b.amount;
    });
  }, [purchases, globalSearch, categoryFilter, statusFilter, paymentFilter, sortBy]);

  const activeFilterCount =
    (categoryFilter !== "ALL" ? 1 : 0) +
    (statusFilter !== "ALL" ? 1 : 0) +
    (paymentFilter !== "ALL" ? 1 : 0) +
    (globalSearch ? 1 : 0);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selectedSet.has(item.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredIds = new Set(filtered.map((f) => f.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((f) => f.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const renderMenu = (item: Purchase) => (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${item.productName}`}
          className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <MoreVertical size={17} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="animate-modal-in z-50 w-44 rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1 shadow-lg"
        >
          <DropdownMenu.Item
            onSelect={() => openPurchaseDrawer(item.id, "view")}
            className="flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-[13px] text-[var(--text-primary)] outline-none hover:bg-[var(--bg-subtle)]"
          >
            <Eye size={14} />
            Open Details
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => openPurchaseDrawer(item.id, "edit")}
            className="flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-[13px] text-[var(--text-primary)] outline-none hover:bg-[var(--bg-subtle)]"
          >
            <Pencil size={14} />
            Edit Purchase
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => downloadReceiptFile(item)}
            className="flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-[13px] text-[var(--text-primary)] outline-none hover:bg-[var(--bg-subtle)]"
          >
            <Download size={14} />
            Download Receipt
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-divider)]" />
          <DropdownMenu.Item
            onSelect={() => setDeleteTarget(item)}
            className="flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-2 text-[13px] text-red-600 outline-none hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <Trash2 size={14} />
            Delete
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-normal tracking-[-0.02em] text-[var(--text-primary)]">
              Receipt Vault
            </h1>
            <span className="rounded-full bg-[#d1fae5] px-2.5 py-1 text-[12px] font-medium text-[#1a472a] tabular-nums dark:bg-[#1a472a] dark:text-[#d1fae5]">
              {purchases.length} Receipts
            </span>
          </div>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            All your purchases, organized in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="md"
            onClick={() => exportPurchasesCsv(filtered)}
            disabled={filtered.length === 0}
          >
            <FileSpreadsheet size={16} />
            Export CSV
          </Button>
          <Button variant="secondary" size="md" onClick={() => setAddModalOpen(true)}>
            Manual Entry
          </Button>
          <Button variant="primary" size="md" onClick={() => navigate("/scanner")}>
            <Plus size={18} />
            Add Receipt
          </Button>
        </div>
      </section>

      {/* Filter & View Bar */}
      <section className="flex flex-col gap-3 border-b border-[var(--border-header)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowFilterRow((v) => !v)}
            className="btn-press inline-flex h-[34px] items-center gap-2 rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <SlidersHorizontal size={15} />
            Filters
            {activeFilterCount > 0 && (
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-[#00b571] text-[10px] font-semibold text-[#0b1215]">
                {activeFilterCount}
              </span>
            )}
          </button>

          {showFilterRow && (
            <>
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as "ALL" | PurchaseCategory)}
                className="h-[34px] rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c === "ALL" ? "All Categories" : c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by warranty status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "ALL" | WarrantyStatus)}
                className="h-[34px] rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
              >
                <option value="ALL">All Warranty Statuses</option>
                <option value="active">Active</option>
                <option value="expiring_soon">Expiring Soon</option>
                <option value="expired">Expired</option>
                <option value="none">No Warranty</option>
              </select>

              {paymentMethods.length > 0 && (
                <select
                  aria-label="Filter by payment method"
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="h-[34px] rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  <option value="ALL">All Payment Methods</option>
                  {paymentMethods.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              )}

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter("ALL");
                    setStatusFilter("ALL");
                    setPaymentFilter("ALL");
                    setGlobalSearch("");
                  }}
                  className="text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
                >
                  Clear all
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <select
            aria-label="Sort receipts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="h-[34px] rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>

          <div
            role="group"
            aria-label="View layout"
            className="inline-flex h-[34px] items-center gap-1 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors",
                viewMode === "grid"
                  ? "bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <LayoutGrid size={14} />
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors",
                viewMode === "list"
                  ? "bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <List size={14} />
              List
            </button>
          </div>
        </div>
      </section>

      {/* Bulk Selection Bar */}
      {selectedIds.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-[#00b571] bg-[var(--bg-mint-soft)] px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              {selectedIds.length} receipt{selectedIds.length === 1 ? "" : "s"} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[12px] font-medium text-[#046307] hover:underline dark:text-[#34d399]"
            >
              Clear selection
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportPurchasesCsv(purchases.filter((p) => selectedSet.has(p.id)))}
            >
              <FileSpreadsheet size={14} />
              Export Selected
            </Button>
            <Button variant="obsidian" size="sm" onClick={() => setBulkDeleteOpen(true)}>
              <Trash2 size={14} />
              Delete Selected
            </Button>
          </div>
        </Card>
      )}

      {/* Receipt Cards or List Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<PackageCheck size={22} />}
          title="No receipts found"
          description="No receipts match your active filters. Reset filters or scan a new purchase receipt."
          actionLabel="Upload New Receipt"
          onAction={() => navigate("/scanner")}
        />
      ) : viewMode === "grid" ? (
        <section
          aria-label="Receipts grid"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {filtered.map((item) => {
            const wStatus = getWarrantyStatus(item);
            const rStatus = getReturnStatus(item);
            const isSelected = selectedSet.has(item.id);
            return (
              <Card
                key={item.id}
                interactive
                className={cn(
                  "flex flex-col justify-between gap-4 p-5",
                  isSelected && "border-[#00b571] bg-[var(--bg-mint-soft)]"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Checkbox.Root
                      aria-label={`Select ${item.productName}`}
                      checked={isSelected}
                      onCheckedChange={() => toggleSelect(item.id)}
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
                        isSelected
                          ? "border-[#1a472a] bg-[#1a472a] text-white"
                          : "border-[var(--border-input)] bg-[var(--bg-surface)]"
                      )}
                    >
                      <Checkbox.Indicator>
                        <Check size={11} strokeWidth={3} />
                      </Checkbox.Indicator>
                    </Checkbox.Root>
                    <CategoryIcon productName={item.productName} category={item.category} />
                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-medium text-[var(--text-primary)]">
                        {item.productName}
                      </h2>
                      <p className="truncate text-[13px] text-[var(--text-secondary)]">
                        {item.vendor}
                      </p>
                    </div>
                  </div>
                  {renderMenu(item)}
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border-divider)] pt-3">
                  <div>
                    <p className="text-[12px] font-medium tabular-nums text-[var(--text-secondary)]">
                      {formatDate(item.purchaseDate, preferences.dateFormat)}
                    </p>
                    <p className="mt-0.5 text-[16px] font-medium tabular-nums text-[var(--text-primary)]">
                      {formatCurrency(item.amount, preferences.currency)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <StatusBadge status={wStatus} />
                    {(rStatus === "open" || rStatus === "closing_soon") && (
                      <StatusBadge status={rStatus} />
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSelectedPurchaseId(item.id)}
                  >
                    View Receipt
                  </Button>
                  <button
                    type="button"
                    onClick={() => downloadReceiptFile(item)}
                    aria-label={`Download ${item.receiptFileName}`}
                    className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Download size={14} />
                  </button>
                </div>
              </Card>
            );
          })}
        </section>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]">
                  <th className="w-10 px-4 py-3.5">
                    <Checkbox.Root
                      aria-label="Select all visible receipts"
                      checked={allFilteredSelected}
                      onCheckedChange={toggleSelectAll}
                      className={cn(
                        "flex size-4 items-center justify-center rounded-[5px] border transition-colors",
                        allFilteredSelected
                          ? "border-[#1a472a] bg-[#1a472a] text-white"
                          : "border-[var(--border-input)] bg-[var(--bg-surface)]"
                      )}
                    >
                      <Checkbox.Indicator>
                        <Check size={11} strokeWidth={3} />
                      </Checkbox.Indicator>
                    </Checkbox.Root>
                  </th>
                  <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Product
                  </th>
                  <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Vendor &amp; Invoice #
                  </th>
                  <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Category
                  </th>
                  <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Date
                  </th>
                  <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                    Amount
                  </th>
                  <th className="px-5 py-3.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Warranty
                  </th>
                  <th className="px-5 py-3.5 text-right text-[12px] font-medium text-[var(--text-secondary)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-divider)]">
                {filtered.map((item) => {
                  const wStatus = getWarrantyStatus(item);
                  const isSelected = selectedSet.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        "hover:bg-[var(--bg-subtle)]/60",
                        isSelected && "bg-[var(--bg-mint-soft)]"
                      )}
                    >
                      <td className="px-4 py-3.5">
                        <Checkbox.Root
                          aria-label={`Select ${item.productName}`}
                          checked={isSelected}
                          onCheckedChange={() => toggleSelect(item.id)}
                          className={cn(
                            "flex size-4 items-center justify-center rounded-[5px] border transition-colors",
                            isSelected
                              ? "border-[#1a472a] bg-[#1a472a] text-white"
                              : "border-[var(--border-input)] bg-[var(--bg-surface)]"
                          )}
                        >
                          <Checkbox.Indicator>
                            <Check size={11} strokeWidth={3} />
                          </Checkbox.Indicator>
                        </Checkbox.Root>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <CategoryIcon
                            productName={item.productName}
                            category={item.category}
                            size="sm"
                          />
                          <span className="text-[14px] font-medium text-[var(--text-primary)]">
                            {item.productName}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-[13px] text-[var(--text-primary)]">{item.vendor}</p>
                        <p className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          {item.invoiceNumber}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-[13px] text-[var(--text-secondary)]">
                        {item.category}
                      </td>
                      <td className="px-5 py-3.5 text-[13px] tabular-nums text-[var(--text-secondary)]">
                        {formatDate(item.purchaseDate, preferences.dateFormat)}
                      </td>
                      <td className="px-5 py-3.5 text-right text-[14px] font-medium tabular-nums text-[var(--text-primary)]">
                        {formatCurrency(item.amount, preferences.currency)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={wStatus} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setSelectedPurchaseId(item.id)}
                          >
                            View
                          </Button>
                          {renderMenu(item)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <AddPurchaseModal open={addModalOpen} onOpenChange={setAddModalOpen} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete receipt?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.productName}" (${deleteTarget.invoiceNumber}) from your Receipt Vault?`
            : ""
        }
        confirmLabel="Delete Receipt"
        destructive
        onConfirm={() => {
          if (deleteTarget) deletePurchase(deleteTarget.id);
        }}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={`Delete ${selectedIds.length} selected receipt${selectedIds.length === 1 ? "" : "s"}?`}
        description="This will permanently remove the selected purchases and their warranty records from your Receipt Vault."
        confirmLabel="Delete Selected"
        destructive
        onConfirm={() => {
          deletePurchasesBulk(selectedIds);
          setSelectedIds([]);
        }}
      />
    </div>
  );
}
