import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { AppProvider, useApp } from "@/context/AppContext";
import { AppRoutes } from "@/routes/AppRoutes";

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
  return (
    <BrowserRouter>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </BrowserRouter>
  );
}
