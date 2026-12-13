import { useNavigate } from "react-router-dom";
import { ArrowLeft, FileQuestion, LayoutDashboard } from "lucide-react";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Button } from "@/components/common/Button";

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-subtle)] px-6 py-12 text-center">
      <div className="w-full max-w-md rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 shadow-sm">
        <div className="mx-auto flex flex-col items-center gap-4">
          <BrandLogo size="md" variant="on-light" />
          <div className="flex size-12 items-center justify-center rounded-full bg-[#d1fae5] text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
            <FileQuestion size={24} />
          </div>
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-[#046307] dark:text-[#34d399]">
              404 • Page Not Found
            </p>
            <h1 className="mt-1 text-[22px] font-medium text-[var(--text-primary)]">
              We couldn&apos;t find that page
            </h1>
            <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
              The link may be outdated or the route doesn&apos;t exist in your Recipio workspace.
            </p>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <Button variant="secondary" size="md" onClick={() => navigate("/")}>
              <ArrowLeft size={16} />
              Landing Page
            </Button>
            <Button variant="primary" size="md" onClick={() => navigate("/dashboard")}>
              <LayoutDashboard size={16} />
              Go to Dashboard
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
