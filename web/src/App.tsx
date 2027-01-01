import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthProvider, useAuth } from './auth'
import { Layout } from './components/Layout'
import { RequireAuth } from './components/common'
import { I18nProvider } from './i18n'
import { AboutPage } from './pages/AboutPage'
import { AdminLayout, AuditPage, MessagesPage, QualityPage, SettingsPage, UsersPage } from './pages/AdminPages'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { PersonEditPage } from './pages/PersonEditPage'
import { PersonPage } from './pages/PersonPage'
import { PersonPhotosPage, PhotoPage, PhotosPage } from './pages/PhotoPages'
import { ProfilePage } from './pages/ProfilePage'
import { RelationshipPage } from './pages/RelationshipPage'
import { SearchPage } from './pages/SearchPage'
import { StatsPage } from './pages/StatsPage'
import { AncestorsPage, DescendantsPage } from './pages/TreePages'
import { WeddingDatesPage } from './pages/WeddingDatesPage'
import { YearPage } from './pages/YearPage'

function AdminHome() {
  const { can } = useAuth()
  return <Navigate to={can('manageSite') ? '/admin/quality' : can('manageUsers') ? '/admin/users' : '/admin/weddings'} replace />
}

/** Pages that need a signed-in user. */
const Private = ({ children }: { children: React.ReactNode }) => <RequireAuth>{children}</RequireAuth>

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="search" element={<Private><SearchPage /></Private>} />
              <Route path="people/new" element={<PersonEditPage />} />
              <Route path="people/:id" element={<Private><PersonPage /></Private>} />
              <Route path="people/:id/edit" element={<PersonEditPage />} />
              <Route path="people/:id/ancestors" element={<Private><AncestorsPage /></Private>} />
              <Route path="people/:id/descendants" element={<Private><DescendantsPage /></Private>} />
              <Route path="people/:id/photos" element={<Private><PersonPhotosPage /></Private>} />
              <Route path="relationship" element={<Private><RelationshipPage /></Private>} />
              <Route path="years/:year" element={<Private><YearPage /></Private>} />
              <Route path="stats" element={<Private><StatsPage /></Private>} />
              <Route path="photos" element={<Private><PhotosPage /></Private>} />
              <Route path="photos/:id" element={<Private><PhotoPage /></Private>} />
              <Route path="admin" element={<AdminLayout />}>
                <Route index element={<AdminHome />} />
                <Route path="quality" element={<QualityPage />} />
                <Route path="weddings" element={<WeddingDatesPage />} />
                <Route path="users" element={<UsersPage />} />
                <Route path="messages" element={<MessagesPage />} />
                <Route path="audit" element={<AuditPage />} />
                <Route path="settings" element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<p className="alert">404</p>} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  )
}
