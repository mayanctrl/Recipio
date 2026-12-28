import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { BrandLogo } from "@/components/common/BrandLogo";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { AppProvider, useApp } from "@/context/AppContext";
import { supabaseEnvError } from "@/lib/supabaseClient";
import { AppRoutes } from "@/routes/AppRoutes";

function ConfigErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-subtle)] px-6 py-12">
      <div className="w-full max-w-lg rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <BrandLogo size="md" variant="on-light" />
          <div>
            <p className="text-[18px] font-semibold leading-tight text-[var(--text-primary)]">
              Recipio
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Every Purchase. Always Protected.
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-[10px] border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div className="space-y-1 text-[13px]">
            <p className="font-semibold">Supabase Configuration Required</p>
            <p className="leading-relaxed">{message}</p>
          </div>
        </div>

        <div className="mt-4 rounded-[8px] border border-[var(--border-divider)] bg-[var(--bg-subtle)] p-4 text-[12.5px] text-[var(--text-secondary)] space-y-1.5">
          <p className="font-medium text-[var(--text-primary)]">
            Required Vercel Environment Variables:
          </p>
          <p>
            <code className="font-mono text-[12px]">VITE_SUPABASE_URL</code>
          </p>
          <p>
            <code className="font-mono text-[12px]">VITE_SUPABASE_PUBLISHABLE_KEY</code>
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-press mt-6 inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#1a472a] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#046307]"
        >
          <RefreshCw size={15} />
          Retry
        </button>
      </div>
    </div>
  );
}

function AppShell() {
  const { resolvedTheme } = useApp();
  return (
    <>
      <AppRoutes />
      <Toaster
        position="bottom-right"
        theme={resolvedTheme}
        richColors
        closeButton
      />
    </>
  );
}

export default function App() {
  if (supabaseEnvError) {
    return <ConfigErrorScreen message={supabaseEnvError} />;
  }

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
