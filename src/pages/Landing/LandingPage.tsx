import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Moon,
  ScanLine,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Button } from "@/components/common/Button";
import { Card } from "@/components/common/Card";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useApp } from "@/context/AppContext";
import { formatCurrency, getWarrantyStatus } from "@/utils/format";

export function LandingPage() {
  const navigate = useNavigate();
  const { auth, profile, purchases, preferences, signIn, resolvedTheme, setTheme } = useApp();

  const ledgerStats = useMemo(() => {
    const active = purchases.filter((p) => {
      const s = getWarrantyStatus(p);
      return s === "active" || s === "expiring_soon";
    });
    const covered = active.reduce((sum, p) => sum + p.amount, 0);
    return { activeCount: active.length, covered };
  }, [purchases]);

  const handleOpenWorkspace = () => {
    if (!auth.isAuthenticated) {
      signIn(profile.email || "mayan@recipio.in", true);
    }
    navigate("/dashboard");
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Header */}
      <header className="border-b border-[var(--border-header)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-3">
            <BrandLogo size="md" variant="on-light" />
            <div>
              <p className="text-[18px] font-medium leading-tight text-[var(--text-primary)]">
                Recipio
              </p>
              <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
                Every Purchase. Always Protected.
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="btn-press inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {resolvedTheme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Button variant="ghost" size="sm" onClick={() => navigate("/signin")}>
              {auth.isAuthenticated ? "Switch Account" : "Sign In"}
            </Button>
            <Button variant="primary" size="sm" onClick={handleOpenWorkspace}>
              Open Vault
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-6 py-16 lg:grid-cols-12 lg:py-20">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#d1fae5] px-3 py-1 text-[12px] font-medium text-[#1a472a] dark:bg-[#1a472a] dark:text-[#d1fae5]">
              <span className="size-1.5 rounded-full bg-[#228b22] dark:bg-[#00b571]" />
              Intelligent Receipt &amp; Warranty Vault
            </div>

            <h1 className="text-[36px] font-normal leading-[1.12] tracking-[-0.025em] sm:text-[46px]">
              <span className="text-[var(--text-primary)]">Every Purchase. </span>
              <span className="text-[#1a472a] dark:text-[#00b571]">Always Protected.</span>
            </h1>

            <p className="max-w-xl text-[15px] leading-relaxed text-[var(--text-secondary)] sm:text-[16px]">
              Upload receipts, invoices, and screenshots in seconds. Recipio extracts every detail
              automatically, tracks warranty and return deadlines, and alerts you before coverage
              expires.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button variant="primary" size="lg" onClick={() => navigate("/signin")}>
                Get Started Free
                <ArrowRight size={17} />
              </Button>
              <Button variant="secondary" size="lg" onClick={handleOpenWorkspace}>
                Explore Live Dashboard
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-[var(--border-header)] pt-5 text-[12px] font-medium text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-[#046307] dark:text-[#34d399]" />
                Automatic OCR extraction
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-[#046307] dark:text-[#34d399]" />
                INR &amp; global receipts
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-[#046307] dark:text-[#34d399]" />
                Custom expiry reminders
              </span>
            </div>
          </div>

          {/* Live Ledger Preview Card */}
          <div className="lg:col-span-6">
            <Card className="rounded-[16px] border-[var(--border-input)] p-6 shadow-sm">
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-divider)] pb-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-[#1a472a] text-[#00b571]">
                    <ShieldCheck size={18} />
                  </span>
                  <div>
                    <p className="text-[16px] font-medium text-[var(--text-primary)]">
                      Protected Purchase Ledger
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {ledgerStats.activeCount} active warranties •{" "}
                      {formatCurrency(ledgerStats.covered, preferences.currency)} covered
                    </p>
                  </div>
                </div>
                <StatusBadge status="synced" label="Synced" />
              </div>

              <div className="divide-y divide-[var(--border-divider)]">
                <div className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                      MacBook Air M3
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Apple Store India • ₹1,14,900
                    </p>
                  </div>
                  <StatusBadge status="expiring_soon" label="5 days left" />
                </div>

                <div className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                      Dyson V12 Detect Slim
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Dyson Official • ₹54,900
                    </p>
                  </div>
                  <StatusBadge status="active" label="Active (24m)" />
                </div>

                <div className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                      Sony WH-1000XM5
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Croma Electronics • ₹26,990
                    </p>
                  </div>
                  <StatusBadge status="open" label="Return Open" />
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* Feature Highlights */}
        <section className="border-t border-[var(--border-header)] bg-[var(--bg-mint-soft)]">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-6 py-14 md:grid-cols-3">
            <article className="space-y-3">
              <span className="inline-flex size-10 items-center justify-center rounded-[8px] bg-[#1a472a] text-[#00b571]">
                <ScanLine size={20} />
              </span>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">Smart OCR Vault</h2>
              <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                Drop any JPG, PNG, or PDF receipt. Recipio extracts vendor, invoice number, amount,
                and warranty dates automatically.
              </p>
            </article>

            <article className="space-y-3">
              <span className="inline-flex size-10 items-center justify-center rounded-[8px] bg-[#1a472a] text-[#00b571]">
                <ShieldCheck size={20} />
              </span>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                Warranty &amp; Returns
              </h2>
              <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                Track remaining coverage days and return eligibility windows in one unified
                protection ledger.
              </p>
            </article>

            <article className="space-y-3">
              <span className="inline-flex size-10 items-center justify-center rounded-[8px] bg-[#1a472a] text-[#00b571]">
                <BellRing size={20} />
              </span>
              <h2 className="text-[18px] font-medium text-[var(--text-primary)]">
                Timely Reminders
              </h2>
              <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                Configure custom alerts 30, 7, 3, or 1 day before any warranty or return window
                expires.
              </p>
            </article>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border-header)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-6 sm:flex-row">
          <div className="flex items-center gap-2.5 text-[12px] font-medium text-[var(--text-secondary)]">
            <span className="text-[16px] text-[var(--text-primary)]">Recipio</span>
            <span>•</span>
            <span>Every Purchase. Always Protected.</span>
          </div>
          <div className="flex items-center gap-5 text-[12px] font-medium text-[var(--text-secondary)]">
            <Link to="/signin" className="hover:text-[var(--text-primary)]">
              Sign In
            </Link>
            <Link to="/dashboard" className="hover:text-[var(--text-primary)]">
              Dashboard
            </Link>
            <span>© 2026 Recipio</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
