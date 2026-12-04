import React, { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./AuthContext";
import { FilterProvider } from "./FilterContext";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { LoadingState } from "../components/DataState";
import { LandingAndSignInPage } from "../features/auth/LandingAndSignInPage";

const AppShell = lazy(() => import("./AppShell").then((m) => ({ default: m.AppShell })));
const OverviewPage = lazy(() => import("../features/dashboard/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const NetworkPage = lazy(() => import("../features/track_network/NetworkPage").then((m) => ({ default: m.NetworkPage })));
const SegmentDetailPage = lazy(() =>
  import("../features/segment_detail/SegmentDetailPage").then((m) => ({ default: m.SegmentDetailPage }))
);
const InspectionsPage = lazy(() =>
  import("../features/inspection_imports/InspectionsPage").then((m) => ({ default: m.InspectionsPage }))
);
const ImportDetailPage = lazy(() =>
  import("../features/inspection_imports/ImportDetailPage").then((m) => ({ default: m.ImportDetailPage }))
);
const MaintenanceQueuePage = lazy(() =>
  import("../features/maintenance/MaintenanceQueuePage").then((m) => ({ default: m.MaintenanceQueuePage }))
);
const PossessionSimulatorPage = lazy(() =>
  import("../features/maintenance/PossessionSimulatorPage").then((m) => ({ default: m.PossessionSimulatorPage }))
);
const WorkOrdersPage = lazy(() =>
  import("../features/maintenance/WorkOrdersPage").then((m) => ({ default: m.WorkOrdersPage }))
);
const WorkOrderDetailPage = lazy(() =>
  import("../features/maintenance/WorkOrderDetailPage").then((m) => ({ default: m.WorkOrderDetailPage }))
);
const TrendsPage = lazy(() => import("../features/analytics/TrendsPage").then((m) => ({ default: m.TrendsPage })));
const ModelsPage = lazy(() => import("../features/analytics/ModelsPage").then((m) => ({ default: m.ModelsPage })));
const PredictionsPage = lazy(() =>
  import("../features/analytics/PredictionsPage").then((m) => ({ default: m.PredictionsPage }))
);
const AdminPage = lazy(() => import("../features/admin/AdminPage").then((m) => ({ default: m.AdminPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="p-8">
        <LoadingState label="Checking session..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/sign-in" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/app/overview" replace />;
  }
  return <>{children}</>;
}

export function AppRouter() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <FilterProvider>
              <Suspense
                fallback={
                  <div className="flex min-h-screen items-center justify-center bg-[#080D16] p-8">
                    <LoadingState label="Loading RailGuard workspace..." />
                  </div>
                }
              >
                <Routes>
                  <Route path="/" element={<LandingAndSignInPage />} />
                  <Route path="/sign-in" element={<LandingAndSignInPage />} />
                  <Route
                    path="/app"
                    element={
                      <ProtectedRoute>
                        <AppShell />
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={<Navigate to="/app/overview" replace />} />
                    <Route path="overview" element={<OverviewPage />} />
                    <Route path="network" element={<NetworkPage />} />
                    <Route path="segments" element={<NetworkPage />} />
                    <Route path="segments/:id" element={<SegmentDetailPage />} />
                    <Route path="predictions" element={<PredictionsPage />} />
                    <Route path="inspections" element={<InspectionsPage />} />
                    <Route path="inspections/:importId" element={<ImportDetailPage />} />
                    <Route path="maintenance/queue" element={<MaintenanceQueuePage />} />
                    <Route path="maintenance/simulator" element={<PossessionSimulatorPage />} />
                    <Route path="maintenance/work-orders" element={<WorkOrdersPage />} />
                    <Route path="maintenance/work-orders/:id" element={<WorkOrderDetailPage />} />
                    <Route path="analytics" element={<ModelsPage />} />
                    <Route path="analytics/trends" element={<TrendsPage />} />
                    <Route path="analytics/models" element={<ModelsPage />} />
                    <Route path="admin" element={<AdminPage />} />
                    <Route path="settings" element={<AdminPage />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </FilterProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
