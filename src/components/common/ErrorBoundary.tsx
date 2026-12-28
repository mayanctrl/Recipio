import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { BrandLogo } from "@/components/common/BrandLogo";

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : "An unexpected application error occurred.";
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error("[Recipio ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-subtle)] px-6 py-12">
          <div className="w-full max-w-md rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center shadow-sm">
            <div className="mx-auto flex w-fit items-center gap-2.5">
              <BrandLogo size="md" variant="on-light" />
              <span className="text-[18px] font-semibold text-[var(--text-primary)]">
                Recipio
              </span>
            </div>

            <div className="mx-auto mt-6 flex size-11 items-center justify-center rounded-full bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">
              <AlertTriangle size={20} />
            </div>

            <h1 className="mt-4 text-[20px] font-medium text-[var(--text-primary)]">
              Something went wrong
            </h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              {this.state.errorMessage}
            </p>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-press mt-6 inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#1a472a] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#046307]"
            >
              <RefreshCw size={15} />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
