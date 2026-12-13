import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "on-dark" | "on-light";
  className?: string;
}

export function BrandLogo({ size = "md", variant = "on-dark", className }: BrandLogoProps) {
  const iconBox =
    size === "sm"
      ? "size-8 rounded-[8px]"
      : size === "lg"
      ? "size-12 rounded-[12px]"
      : "size-9 rounded-[8px]";

  const iconSize = size === "lg" ? 24 : 18;

  return (
    <div
      className={cn(
        "flex items-center justify-center shrink-0 border",
        variant === "on-dark"
          ? "bg-[#00b571]/15 border-[#00b571]/40 text-[#00b571]"
          : "bg-[#1a472a] border-[#1a472a] text-[#00b571]",
        iconBox,
        className
      )}
      aria-hidden="true"
    >
      <ShieldCheck size={iconSize} strokeWidth={2.2} />
    </div>
  );
}
