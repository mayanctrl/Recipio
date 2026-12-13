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
  const { auth } = useApp();
  const location = useLocation();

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
