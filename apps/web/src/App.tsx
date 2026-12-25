import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { isLiveSupabase } from './lib/supabase';
import { setupRealtimeSync } from './lib/realtimeSync';
import { MainLayout } from './components/layout/MainLayout';
import { SignInPage } from './pages/SignInPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventsPage } from './pages/EventsPage';
import { EventDetailsPage } from './pages/EventDetailsPage';
import { CalendarPage } from './pages/CalendarPage';
import { ArtistsPage } from './pages/ArtistsPage';
import { VenuesPage } from './pages/VenuesPage';
import { BCEFinancePage } from './pages/BCEFinancePage';
import { SelfFeedbackPage } from './pages/SelfFeedbackPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { InvoicesPage } from './pages/InvoicesPage';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!user || !isLiveSupabase) return;
    return setupRealtimeSync(queryClient);
  }, [user, queryClient]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F8F8] text-xs text-[#6B7280]">
        Loading authorized session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<SignInPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="events" element={<EventsPage />} />
            <Route path="events/:id" element={<EventDetailsPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="artists" element={<ArtistsPage />} />
            <Route path="venues" element={<VenuesPage />} />
            <Route path="finance" element={<BCEFinancePage />} />
            <Route path="feedback" element={<SelfFeedbackPage />} />
            <Route path="users" element={<UserManagementPage />} />
            <Route path="invoices" element={<InvoicesPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};
