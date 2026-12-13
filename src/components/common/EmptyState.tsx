import * as React from "react";
import { Button } from "@/components/common/Button";

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--border-input)] bg-[var(--bg-dropzone)] px-6 py-12 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
        {icon}
      </div>
      <h3 className="mt-4 text-[16px] font-medium text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)]">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
