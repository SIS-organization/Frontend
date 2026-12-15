import { Navigate, Route, Routes } from "react-router-dom";
import AdminLayout from "./AdminLayout";
import AdminActivityImportPage from "./pages/AdminActivityImportPage";
import AdminActivityManagePage from "./pages/AdminActivityManagePage";
import AdminActivityNewPage from "./pages/AdminActivityNewPage";
import AdminBlockFacilityPage from "./pages/AdminBlockFacilityPage";
import AdminBookingsPage from "./pages/AdminBookingsPage";
import AdminFacilitiesPage from "./pages/AdminFacilitiesPage";
import AdminFacilityReportsPage from "./pages/AdminFacilityReportsPage";
import AdminHelpPage from "./pages/AdminHelpPage";
import AdminIncidentPage from "./pages/AdminIncidentPage";
import AdminJournalPage from "./pages/AdminJournalPage";
import AdminPaymentsPage from "./pages/AdminPaymentsPage";
import AdminReportsPage from "./pages/AdminReportsPage";
import AdminSchedulePage from "./pages/AdminSchedulePage";
import AdminUserProfilePage from "./pages/AdminUserProfilePage";
import AdminUsersPage from "./pages/AdminUsersPage";

// Rutele zonei /admin/*.
//
// Acest fișier (și tot ce importă) se încarcă separat (React.lazy în App.tsx) și
// DOAR după ce RequireAdmin a confirmat la server rolul de administrator. Astfel,
// browserul unui student nu descarcă niciodată codul paginilor de administrare.
//
// Secțiunea „Orar și incidente”:
//   /admin/orar                    → orarul zilei
//   /admin/orar/activitate-noua    → „Adaugă activitate USV”
//   /admin/orar/import             → „Importă orarul din CSV” (verificare, apoi import)
//   /admin/orar/activitati/:id     → „Gestionează activitatea USV”
//   /admin/orar/blocare            → „Blocare pentru mentenanță”
//   /admin/orar/incidente/:id      → „Deblocare anticipată” (detalii, istoric, redeschidere)
// Secțiunea „Facilități”:
//   /admin/facilitati              → lista facilităților (adaugă, editează, dezactivează)
// Secțiunea „Sesizări”:
//   /admin/sesizari                → sesizările utilizatorilor (file pe stări, răspuns, schimbarea stării)
// Secțiunea „Rezervări”:
//   /admin/rezervari               → lista rezervărilor (file, căutare, filtre)
// Secțiunea „Plăți”:
//   /admin/plati                   → toate plățile (totaluri, căutare, filtre, export, rambursare)
// Secțiunea „Utilizatori”:
//   /admin/utilizatori             → directorul comunității (totaluri, căutare, filtre)
//   /admin/utilizatori/:userId     → „Profil utilizator” (profil, acces, rezervări recente)
// Secțiunea „Rapoarte”:
//   /admin/rapoarte                → raportul de activitate pe lună (indicatori, facilități, export)
// Secțiunea „Jurnal și notificări”:
//   /admin/jurnal                  → jurnalul zilei (filtre, export) și coada de livrare a alertelor
// „Ajutor și regulament”:
//   /admin/ajutor                  → regulile platformei (GET /rules) și unde se află fiecare acțiune
// Orice altă adresă /admin/... duce înapoi la orar.
export default function AdminApp() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route path="orar" element={<AdminSchedulePage />} />
        <Route path="orar/activitate-noua" element={<AdminActivityNewPage />} />
        <Route path="orar/import" element={<AdminActivityImportPage />} />
        <Route path="orar/activitati/:activityId" element={<AdminActivityManagePage />} />
        <Route path="orar/blocare" element={<AdminBlockFacilityPage />} />
        <Route path="orar/incidente/:incidentId" element={<AdminIncidentPage />} />
        <Route path="facilitati" element={<AdminFacilitiesPage />} />
        <Route path="sesizari" element={<AdminFacilityReportsPage />} />
        <Route path="rezervari" element={<AdminBookingsPage />} />
        <Route path="plati" element={<AdminPaymentsPage />} />
        <Route path="utilizatori" element={<AdminUsersPage />} />
        <Route path="utilizatori/:userId" element={<AdminUserProfilePage />} />
        <Route path="rapoarte" element={<AdminReportsPage />} />
        <Route path="jurnal" element={<AdminJournalPage />} />
        <Route path="ajutor" element={<AdminHelpPage />} />
        <Route path="*" element={<Navigate to="/admin/orar" replace />} />
      </Route>
    </Routes>
  );
}
