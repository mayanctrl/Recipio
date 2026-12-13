import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[8px] bg-[#e6ece9] dark:bg-[#1d2b33]",
        className
      )}
    />
  );
}
