import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Calendar,
  Download,
  Eye,
  FileText,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/common/Button";
import { CategoryIcon } from "@/components/common/CategoryIcon";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Modal } from "@/components/common/Modal";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import type { Purchase, PurchaseCategory } from "@/types/recipio";
import {
  addMonthsToDate,
  formatCurrency,
  formatDate,
} from "@/utils/format";
import { evaluateReturnWindow, evaluateWarranty } from "@/warranty/warrantyEngine";

const CATEGORIES: PurchaseCategory[] = [
  "Electronics",
  "Appliances",
  "Furniture",
  "Accessories",
  "Software",
  "Others",
];

export function PurchaseDetailDrawer() {
  const {
    purchases,
    selectedPurchaseId,
    setSelectedPurchaseId,
    drawerMode,
    setDrawerMode,
    preferences,
    updatePurchase,
    deletePurchase,
    downloadReceiptFile,
    getStoredReceiptFile,
  } = useApp();

  const purchase = purchases.find((p) => p.id === selectedPurchaseId) ?? null;
  const editing = drawerMode === "edit";
  const setEditing = (next: boolean) => setDrawerMode(next ? "edit" : "view");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [storedObjectUrl, setStoredObjectUrl] = useState<string | null>(null);
  const [storedMimeType, setStoredMimeType] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Purchase>>({});

  useEffect(() => {
    if (purchase) {
      setDraft({ ...purchase });
      setPreviewOpen(false);
    }
  }, [purchase]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setStoredObjectUrl(null);
    setStoredMimeType(null);

    if (purchase?.hasStoredFile) {
      void getStoredReceiptFile(purchase.id).then((rec) => {
        if (!active || !rec?.blob) return;
        createdUrl = URL.createObjectURL(rec.blob);
        setStoredObjectUrl(createdUrl);
        setStoredMimeType(rec.mimeType);
      });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [purchase?.id, purchase?.hasStoredFile, getStoredReceiptFile]);

  if (!purchase) return null;

  const warrantyEval = evaluateWarranty(purchase);
  const returnEval = evaluateReturnWindow(purchase);
  const wStatus = warrantyEval.status;
  const wDays = warrantyEval.daysRemaining;
  const wElapsed = warrantyEval.elapsedPct;
  const rStatus = returnEval.status;
  const rDays = returnEval.daysRemaining;
  const previewSrc =
    purchase.receiptPreviewDataUrl ||
    (storedObjectUrl && storedMimeType && storedMimeType.startsWith("image/") ? storedObjectUrl : undefined);
  const storedPdfUrl =
    storedObjectUrl && (storedMimeType === "application/pdf" || purchase.receiptFileType === "pdf")
      ? storedObjectUrl
      : undefined;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const months = Math.max(0, Number(draft.warrantyDurationMonths ?? purchase.warrantyDurationMonths));
    const startDate = months > 0 ? draft.warrantyStartDate || draft.purchaseDate || purchase.purchaseDate : "";
    const expiryDate =
      months > 0
        ? draft.warrantyExpiryDate || addMonthsToDate(startDate, months)
        : "";

    updatePurchase(purchase.id, {
      productName: draft.productName?.trim() || purchase.productName,
      vendor: draft.vendor?.trim() || purchase.vendor,
      invoiceNumber: draft.invoiceNumber?.trim() || purchase.invoiceNumber,
      purchaseDate: draft.purchaseDate || purchase.purchaseDate,
      amount: Number(draft.amount) || purchase.amount,
      category: (draft.category as PurchaseCategory) || purchase.category,
      warrantyDurationMonths: months,
      warrantyStartDate: startDate,
      warrantyExpiryDate: expiryDate,
      returnDeadline: draft.returnDeadline ?? purchase.returnDeadline,
      warrantyProvider: draft.warrantyProvider?.trim() || undefined,
      notes: draft.notes?.trim() || undefined,
    });
    setEditing(false);
  };

  return (
    <>
      <DialogPrimitive.Root
        open={Boolean(selectedPurchaseId)}
        onOpenChange={(open) => {
          if (!open) setSelectedPurchaseId(null);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#0b1215]/40 backdrop-blur-[1px]" />
          <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl focus:outline-none">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-header)] px-6 py-5">
              <div className="flex items-center gap-3 min-w-0">
                <CategoryIcon productName={purchase.productName} category={purchase.category} />
                <div className="min-w-0">
                  <DialogPrimitive.Title className="truncate text-[17px] font-medium text-[var(--text-primary)]">
                    {purchase.productName}
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="truncate text-[13px] text-[var(--text-secondary)]">
                    {purchase.vendor} • {purchase.invoiceNumber}
                  </DialogPrimitive.Description>
                </div>
              </div>
              <DialogPrimitive.Close
                aria-label="Close purchase details"
                className="btn-press inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X size={16} />
              </DialogPrimitive.Close>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {!editing ? (
                <>
                  <div className="flex items-center justify-between rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
                    <div>
                      <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Purchase Amount
                      </p>
                      <p className="mt-1 text-[24px] font-medium tabular-nums text-[var(--text-primary)]">
                        {formatCurrency(purchase.amount, preferences.currency)}
                      </p>
                    </div>
                    <StatusBadge status={wStatus} />
                  </div>

                  {/* Invoice Preview Card */}
                  <div className="rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-dropzone)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a]">
                          <FileText size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {purchase.receiptFileName}
                          </p>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            {purchase.receiptFileType.toUpperCase()} • {purchase.receiptFileSize}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setPreviewOpen(true)}
                        >
                          <Eye size={14} />
                          Preview
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => downloadReceiptFile(purchase)}
                          aria-label={`Download ${purchase.receiptFileName}`}
                        >
                          <Download size={14} />
                        </Button>
                      </div>
                    </div>

                    {previewSrc && (
                      <button
                        type="button"
                        onClick={() => setPreviewOpen(true)}
                        className="block w-full overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)]"
                      >
                        <img
                          src={previewSrc}
                          alt={purchase.receiptFileName}
                          className="max-h-40 w-full object-cover object-top"
                        />
                      </button>
                    )}
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 gap-4 rounded-[12px] border border-[var(--border-default)] p-4">
                    <div>
                      <p className="text-[12px] text-[var(--text-secondary)]">Purchase Date</p>
                      <p className="mt-1 text-[14px] font-medium tabular-nums text-[var(--text-primary)]">
                        {formatDate(purchase.purchaseDate, preferences.dateFormat)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-[var(--text-secondary)]">Category</p>
                      <p className="mt-1 text-[14px] font-medium text-[var(--text-primary)]">
                        {purchase.category}
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-[var(--text-secondary)]">Invoice Number</p>
                      <p className="mt-1 text-[14px] font-medium tabular-nums text-[var(--text-primary)]">
                        {purchase.invoiceNumber}
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-[var(--text-secondary)]">Return Window</p>
                      <p className="mt-1 text-[14px] font-medium text-[var(--text-primary)]">
                        {purchase.returnDeadline
                          ? rStatus === "closed"
                            ? `Closed (${formatDate(purchase.returnDeadline, preferences.dateFormat)})`
                            : `${rDays === 1 ? "Closes tomorrow" : `${rDays} days left`}`
                          : "N/A"}
                      </p>
                    </div>
                  </div>

                  {/* Warranty Coverage Progress */}
                  <div className="rounded-[12px] border border-[var(--border-default)] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-primary)]">
                        <ShieldCheck size={16} className="text-[#046307] dark:text-[#34d399]" />
                        Warranty Coverage
                      </span>
                      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                        {purchase.warrantyDurationMonths > 0
                          ? `${purchase.warrantyDurationMonths} Months`
                          : "None"}
                      </span>
                    </div>
                    {purchase.warrantyDurationMonths > 0 ? (
                      <>
                        {purchase.warrantyProvider && (
                          <p className="text-[12px] font-medium text-[#046307] dark:text-[#34d399]">
                            {purchase.warrantyProvider}
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                          <span>
                            {wStatus === "expired"
                              ? warrantyEval.daysOverdue === 0
                                ? "Expired today"
                                : `Expired ${warrantyEval.daysOverdue} days ago`
                              : `${wDays} days remaining`}
                          </span>
                          <span className="tabular-nums font-medium text-[var(--text-primary)]">
                            {wElapsed}% elapsed
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-divider)]">
                          <div
                            className={
                              wStatus === "expiring_soon"
                                ? "h-full rounded-full bg-[#0b1215] dark:bg-[#00b571]"
                                : wStatus === "expired"
                                ? "h-full rounded-full bg-[#36454f]"
                                : "h-full rounded-full bg-[#00b571]"
                            }
                            style={{ width: `${wElapsed}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] pt-1">
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={12} />
                            Start: {formatDate(purchase.warrantyStartDate, preferences.dateFormat)}
                          </span>
                          <span>
                            Expiry: {formatDate(purchase.warrantyExpiryDate, preferences.dateFormat)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="text-[13px] text-[var(--text-secondary)]">
                        No warranty duration recorded for this purchase. Click Edit to add warranty dates.
                      </p>
                    )}
                  </div>

                  {purchase.notes && (
                    <div className="rounded-[12px] border border-[var(--border-default)] p-4">
                      <p className="text-[12px] font-medium text-[var(--text-secondary)]">Notes</p>
                      <p className="mt-1 text-[13px] text-[var(--text-primary)]">{purchase.notes}</p>
                    </div>
                  )}

                  {purchase.lineItems && purchase.lineItems.length > 0 && (
                    <div className="rounded-[12px] border border-[var(--border-default)] p-4 space-y-2">
                      <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Extracted Line Items ({purchase.lineItems.length})
                      </p>
                      <ul className="divide-y divide-[var(--border-divider)] text-[13px]">
                        {purchase.lineItems.map((li, idx) => (
                          <li key={`${li.name}-${idx}`} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="truncate text-[var(--text-primary)]">
                              {li.quantity ? `${li.quantity}× ` : ""}
                              {li.name}
                            </span>
                            {li.totalPrice !== null && li.totalPrice !== undefined && (
                              <span className="shrink-0 font-medium tabular-nums text-[var(--text-secondary)]">
                                {li.totalPrice.toLocaleString()}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {purchase.rawOcrText && (
                    <details className="rounded-[12px] border border-[var(--border-default)] p-4">
                      <summary className="cursor-pointer text-[12px] font-medium text-[var(--text-secondary)]">
                        Inspect Extracted OCR Text
                        {purchase.extractionSource ? ` (${purchase.extractionSource})` : ""}
                      </summary>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-[8px] bg-[var(--bg-subtle)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                        {purchase.rawOcrText}
                      </pre>
                    </details>
                  )}
                </>
              ) : (
                <form id="edit-purchase-form" onSubmit={handleSave} className="space-y-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                      Product Name
                    </label>
                    <input
                      type="text"
                      required
                      value={draft.productName ?? ""}
                      onChange={(e) => setDraft({ ...draft, productName: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Vendor
                      </label>
                      <input
                        type="text"
                        required
                        value={draft.vendor ?? ""}
                        onChange={(e) => setDraft({ ...draft, vendor: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Invoice Number
                      </label>
                      <input
                        type="text"
                        required
                        value={draft.invoiceNumber ?? ""}
                        onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={draft.amount ?? 0}
                        onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] tabular-nums text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Category
                      </label>
                      <select
                        value={draft.category ?? "Electronics"}
                        onChange={(e) =>
                          setDraft({ ...draft, category: e.target.value as PurchaseCategory })
                        }
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 py-2 text-[14px] text-[var(--text-primary)]"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Warranty (Months)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={draft.warrantyDurationMonths ?? 0}
                        onChange={(e) => {
                          const months = Math.max(0, Number(e.target.value));
                          const start = draft.warrantyStartDate || draft.purchaseDate || purchase.purchaseDate;
                          setDraft({
                            ...draft,
                            warrantyDurationMonths: months,
                            warrantyStartDate: months > 0 ? start : "",
                            warrantyExpiryDate: months > 0 ? addMonthsToDate(start, months) : "",
                          });
                        }}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Warranty Provider
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. AppleCare Standard"
                        value={draft.warrantyProvider ?? ""}
                        onChange={(e) => setDraft({ ...draft, warrantyProvider: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Warranty Start
                      </label>
                      <input
                        type="date"
                        value={draft.warrantyStartDate ?? ""}
                        onChange={(e) => {
                          const start = e.target.value;
                          const months = Number(draft.warrantyDurationMonths ?? 0);
                          setDraft({
                            ...draft,
                            warrantyStartDate: start,
                            warrantyExpiryDate:
                              months > 0 && start ? addMonthsToDate(start, months) : draft.warrantyExpiryDate,
                          });
                        }}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Warranty Expiry
                      </label>
                      <input
                        type="date"
                        value={draft.warrantyExpiryDate ?? ""}
                        onChange={(e) => setDraft({ ...draft, warrantyExpiryDate: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Purchase Date
                      </label>
                      <input
                        type="date"
                        value={draft.purchaseDate ?? ""}
                        onChange={(e) => setDraft({ ...draft, purchaseDate: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                        Return Deadline
                      </label>
                      <input
                        type="date"
                        value={draft.returnDeadline ?? ""}
                        onChange={(e) => setDraft({ ...draft, returnDeadline: e.target.value })}
                        className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-primary)] mb-1.5">
                      Notes
                    </label>
                    <textarea
                      rows={3}
                      value={draft.notes ?? ""}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 py-2 text-[14px] text-[var(--text-primary)]"
                    />
                  </div>
                </form>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--border-header)] px-6 py-4">
              {!editing ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/30"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={15} />
                    Delete
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                      <Pencil size={14} />
                      Edit Purchase
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => setSelectedPurchaseId(null)}>
                      Done
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" form="edit-purchase-form" variant="primary" size="sm">
                    Save Changes
                  </Button>
                </>
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete receipt?"
        description={`This will permanently remove "${purchase.productName}" and its warranty record from your Receipt Vault.`}
        confirmLabel="Delete Receipt"
        destructive
        onConfirm={() => deletePurchase(purchase.id)}
      />

      <Modal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={purchase.receiptFileName}
        description={`${purchase.vendor} • ${purchase.invoiceNumber || "No Invoice #"}`}
        maxWidthClass="max-w-lg"
      >
        {previewSrc ? (
          <div className="flex flex-col items-center gap-4">
            <img
              src={previewSrc}
              alt={purchase.receiptFileName}
              className="max-h-[65dvh] w-full rounded-[8px] border border-[var(--border-default)] object-contain"
            />
            <div className="flex w-full justify-end">
              <Button variant="primary" size="sm" onClick={() => downloadReceiptFile(purchase)}>
                <Download size={14} />
                Download Receipt
              </Button>
            </div>
          </div>
        ) : storedPdfUrl ? (
          <div className="flex flex-col gap-4">
            <iframe
              src={storedPdfUrl}
              title={purchase.receiptFileName}
              className="h-[60dvh] w-full rounded-[8px] border border-[var(--border-default)] bg-white"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(false)}>
                Close
              </Button>
              <Button variant="primary" size="sm" onClick={() => downloadReceiptFile(purchase)}>
                <Download size={14} />
                Download PDF
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[10px] border border-[var(--border-default)] bg-white p-6 text-[#0b1215] shadow-sm">
              <div className="flex items-start justify-between border-b border-[#e6e6e6] pb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1a472a]">
                    Verified Tax Invoice
                  </p>
                  <p className="mt-1 text-[16px] font-semibold">{purchase.vendor}</p>
                </div>
                <span className="rounded bg-[#d1fae5] px-2 py-0.5 text-[11px] font-medium text-[#1a472a]">
                  {purchase.invoiceNumber}
                </span>
              </div>

              <div className="mt-4 space-y-2.5 text-[13px]">
                <div className="flex justify-between text-[#36454f]">
                  <span>Purchase Date</span>
                  <span className="font-medium tabular-nums text-[#0b1215]">
                    {formatDate(purchase.purchaseDate, preferences.dateFormat)}
                  </span>
                </div>
                <div className="flex justify-between text-[#36454f]">
                  <span>Category</span>
                  <span className="font-medium text-[#0b1215]">{purchase.category}</span>
                </div>
                <div className="border-t border-dashed border-[#d9d9d9] pt-3">
                  <p className="font-semibold text-[#0b1215]">{purchase.productName}</p>
                  {purchase.notes && <p className="mt-0.5 text-[12px] text-[#36454f]">{purchase.notes}</p>}
                </div>
                <div className="flex justify-between border-t border-[#e6e6e6] pt-3 text-[15px] font-semibold">
                  <span>Total Paid</span>
                  <span className="tabular-nums text-[#1a472a]">
                    {formatCurrency(purchase.amount, preferences.currency)}
                  </span>
                </div>
                <div className="rounded-[8px] bg-[#f6fefa] p-3 text-[12px] text-[#36454f] space-y-1">
                  <p>
                    <strong className="text-[#0b1215]">Warranty:</strong>{" "}
                    {purchase.warrantyDurationMonths > 0
                      ? `${purchase.warrantyDurationMonths} Months (Expires ${formatDate(
                          purchase.warrantyExpiryDate,
                          preferences.dateFormat
                        )})`
                      : "No manufacturer warranty"}
                  </p>
                  {purchase.warrantyProvider && (
                    <p>
                      <strong className="text-[#0b1215]">Provider:</strong> {purchase.warrantyProvider}
                    </p>
                  )}
                  <p>
                    <strong className="text-[#0b1215]">Return Deadline:</strong>{" "}
                    {purchase.returnDeadline
                      ? formatDate(purchase.returnDeadline, preferences.dateFormat)
                      : "N/A"}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(false)}>
                Close
              </Button>
              <Button variant="primary" size="sm" onClick={() => downloadReceiptFile(purchase)}>
                <Download size={14} />
                Download Ledger Copy
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
