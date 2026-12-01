import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./AuthContext";
import { FilterProvider } from "./FilterContext";
import { AppShell } from "./AppShell";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { LoadingState } from "../components/DataState";
import { LandingAndSignInPage } from "../features/auth/LandingAndSignInPage";
import { OverviewPage } from "../features/dashboard/OverviewPage";
import { NetworkPage } from "../features/track_network/NetworkPage";
import { SegmentDetailPage } from "../features/segment_detail/SegmentDetailPage";
import { InspectionsPage } from "../features/inspection_imports/InspectionsPage";
import { ImportDetailPage } from "../features/inspection_imports/ImportDetailPage";
import { MaintenanceQueuePage } from "../features/maintenance/MaintenanceQueuePage";
import { WorkOrdersPage } from "../features/maintenance/WorkOrdersPage";
import { WorkOrderDetailPage } from "../features/maintenance/WorkOrderDetailPage";
import { TrendsPage } from "../features/analytics/TrendsPage";
import { ModelsPage } from "../features/analytics/ModelsPage";
import { PredictionsPage } from "../features/analytics/PredictionsPage";
import { AdminPage } from "../features/admin/AdminPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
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
            </FilterProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
