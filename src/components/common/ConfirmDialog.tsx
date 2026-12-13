import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/common/Button";
import { Modal } from "@/components/common/Modal";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} maxWidthClass="max-w-md">
      <div className="flex items-start gap-3">
        <div
          className={
            destructive
              ? "flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400"
              : "flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[#d1fae5] text-[#1a472a]"
          }
        >
          <AlertTriangle size={20} />
        </div>
        <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">{description}</p>
      </div>
      <div className="mt-6 flex items-center justify-end gap-3 border-t border-[var(--border-divider)] pt-4">
        <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? "obsidian" : "primary"}
          size="sm"
          onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
