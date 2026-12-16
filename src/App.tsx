import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { BookingsProvider } from "./context/BookingsContext";
import Layout from "./components/layout/Layout";
import RequireAuth from "./components/auth/RequireAuth";
import RequireAdmin from "./components/auth/RequireAdmin";
import LoginPage from "./pages/LoginPage";
import UsvAccountPage from "./pages/UsvAccountPage";
import FacilitiesPage from "./pages/FacilitiesPage";
import FacilityDetailPage from "./pages/FacilityDetailPage";
import MyBookingsPage from "./pages/MyBookingsPage";
import MyPaymentsPage from "./pages/MyPaymentsPage";
import NotificationsPage from "./pages/NotificationsPage";
import QuickCancelPage from "./pages/QuickCancelPage";
import ReportsPage from "./pages/ReportsPage";
import ProfilePage from "./pages/ProfilePage";
import HelpPage from "./pages/HelpPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";

// Zona de administrare se descarcă abia după ce serverul confirmă rolul de administrator.
const AdminApp = lazy(() => import("./admin/AdminApp"));

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route path="verifica-email" element={<VerifyEmailPage />} />
        <Route path="login/usv" element={<UsvAccountPage />} />
        <Route
          path="admin/*"
          element={
            <RequireAuth>
              <RequireAdmin>
                <Suspense fallback={null}>
                  <AdminApp />
                </Suspense>
              </RequireAdmin>
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth>
              <BookingsProvider>
                <Layout />
              </BookingsProvider>
            </RequireAuth>
          }
        >
          <Route index element={<FacilitiesPage />} />
          <Route path="facilitati/:id" element={<FacilityDetailPage />} />
          <Route path="programari" element={<MyBookingsPage />} />
          <Route path="plati" element={<MyPaymentsPage />} />
          <Route path="sesizari" element={<ReportsPage />} />
          <Route path="profil" element={<ProfilePage />} />
          <Route path="ajutor" element={<HelpPage />} />
          <Route path="notificari" element={<NotificationsPage />} />
          <Route path="anulare-rapida/:token" element={<QuickCancelPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
