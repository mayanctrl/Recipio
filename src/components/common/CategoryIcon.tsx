import {
  Armchair,
  Coffee,
  Headphones,
  Keyboard,
  Laptop,
  Monitor,
  Package,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PurchaseCategory } from "@/types/recipio";

interface CategoryIconProps {
  productName?: string;
  category: PurchaseCategory;
  size?: "sm" | "md";
  className?: string;
}

export function CategoryIcon({
  productName = "",
  category,
  size = "md",
  className,
}: CategoryIconProps) {
  const lower = productName.toLowerCase();

  const renderIcon = () => {
    const iconSize = size === "sm" ? 18 : 20;
    if (lower.includes("macbook") || lower.includes("laptop")) {
      return <Laptop size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("monitor") || lower.includes("display")) {
      return <Monitor size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("headphone") || lower.includes("sony") || lower.includes("bose")) {
      return <Headphones size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("nespresso") || lower.includes("coffee")) {
      return <Coffee size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("dyson") || lower.includes("vacuum")) {
      return <Sparkles size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("keyboard")) {
      return <Keyboard size={iconSize} strokeWidth={1.9} />;
    }
    if (lower.includes("ipad") || lower.includes("kindle") || lower.includes("phone")) {
      return <Smartphone size={iconSize} strokeWidth={1.9} />;
    }
    if (category === "Furniture") {
      return <Armchair size={iconSize} strokeWidth={1.9} />;
    }
    return <Package size={iconSize} strokeWidth={1.9} />;
  };

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center shrink-0 rounded-[8px] bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]",
        size === "sm" ? "size-9" : "size-10",
        className
      )}
      aria-hidden="true"
    >
      {renderIcon()}
    </span>
  );
}
