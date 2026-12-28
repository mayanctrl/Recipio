import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { useApp } from "@/context/AppContext";
import { AnalyticsPage } from "@/pages/Analytics/AnalyticsPage";
import { SignInPage } from "@/pages/Auth/SignInPage";
import { DashboardPage } from "@/pages/Dashboard/DashboardPage";
import { LandingPage } from "@/pages/Landing/LandingPage";
import { NotFoundPage } from "@/pages/NotFound/NotFoundPage";
import { NotificationsPage } from "@/pages/Notifications/NotificationsPage";
import { ReceiptVaultPage } from "@/pages/ReceiptVault/ReceiptVaultPage";
import { SettingsPage } from "@/pages/Settings/SettingsPage";
import { SmartScannerPage } from "@/pages/SmartScanner/SmartScannerPage";
import { WarrantyReturnsPage } from "@/pages/WarrantyReturns/WarrantyReturnsPage";

function ProtectedLayout() {
  const { auth, isHydrating } = useApp();
  const location = useLocation();

  if (isHydrating) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-app)]">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="size-8 animate-spin rounded-full border-2 border-[#00b571] border-t-transparent" />
          <p className="text-[13px] font-medium text-[var(--text-secondary)]">
            Restoring your Recipio session...
          </p>
        </div>
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    return <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />;
  }

  return <AppLayout />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/signin" element={<SignInPage />} />

      <Route element={<ProtectedLayout />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/vault" element={<ReceiptVaultPage />} />
        <Route path="/scanner" element={<SmartScannerPage />} />
        <Route path="/warranty" element={<WarrantyReturnsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
