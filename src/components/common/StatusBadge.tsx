import { cn } from "@/lib/utils";
import type { ReturnStatus, WarrantyStatus } from "@/types/recipio";

interface StatusBadgeProps {
  status: WarrantyStatus | ReturnStatus | "synced" | "review";
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  if (status === "expiring_soon" || status === "closing_soon") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-[#0b1215] px-2.5 py-1 text-[12px] font-medium leading-none text-white whitespace-nowrap dark:bg-[#00b571] dark:text-[#0b1215]",
          className
        )}
      >
        <span className="size-1.5 rounded-full bg-[#00b571] dark:bg-[#0b1215]" aria-hidden="true" />
        {label ?? (status === "closing_soon" ? "Closes soon" : "Expiring Soon")}
      </span>
    );
  }

  if (status === "active" || status === "open" || status === "synced" || status === "review") {
    const defaultLabel =
      status === "open"
        ? "Return Open"
        : status === "synced"
        ? "Synced"
        : status === "review"
        ? "Review Required"
        : "Active";

    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-2.5 py-1 text-[12px] font-medium leading-none text-[#1a472a] whitespace-nowrap dark:bg-[#1a472a] dark:text-[#d1fae5]",
          className
        )}
      >
        {(status === "active" || status === "open") && (
          <span className="size-1.5 rounded-full bg-[#228b22] dark:bg-[#00b571]" aria-hidden="true" />
        )}
        {label ?? defaultLabel}
      </span>
    );
  }

  if (status === "expired" || status === "closed") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-[#f1f5f9] px-2.5 py-1 text-[12px] font-medium leading-none text-[#36454f] whitespace-nowrap dark:bg-[#1d2b33] dark:text-[#b4c2c9]",
          className
        )}
      >
        {label ?? (status === "closed" ? "Closed" : "Expired")}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-[var(--border-default)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--text-secondary)] whitespace-nowrap",
        className
      )}
    >
      {label ?? "No Warranty"}
    </span>
  );
}
