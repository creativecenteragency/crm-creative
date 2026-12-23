import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import SettingsShell from './components/SettingsShell'
import Layout from './components/Layout'
import Login from './pages/Login'
import SetPassword from './pages/SetPassword'
import OAuthConsent from './pages/OAuthConsent'
import OpenResourcePage from './pages/OpenResourcePage'
import ResourcesPage from './pages/ResourcesPage'
import MarketingPage from './pages/MarketingPage'
import UnsubscribePage from './pages/UnsubscribePage'
import TodayPage from './pages/TodayPage'
import LeadsPage from './pages/LeadsPage'
import KanbanPage from './pages/KanbanPage'
import ClientsPage from './pages/ClientsPage'
import OpportunitiesPage from './pages/OpportunitiesPage'
import MetricsPage from './pages/MetricsPage'
import FollowUpsPage from './pages/FollowUpsPage'
import TemplatesPage from './pages/TemplatesPage'
import BrandSettingsPage from './pages/BrandSettingsPage'
import ConfigPage from './pages/ConfigPage'
import WorkspaceUsersPage from './pages/WorkspaceUsersPage'
import AdminWorkspaces from './pages/admin/AdminWorkspaces'
import WorkspaceSettings from './pages/admin/WorkspaceSettings'

function Home() {
  const { profile, workspaces, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-slate-500">Cargando…</div>
  if (workspaces.length > 0) return <Navigate to={`/w/${workspaces[0].id}/hoy`} replace />
  if (profile?.is_master) return <Navigate to="/admin" replace />
  return <div className="p-8 text-sm text-slate-500">Todavía no tenés ningún cliente asignado.</div>
}

export default function App() {
  const { passwordRecovery } = useAuth()
  if (passwordRecovery) return <SetPassword />

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/oauth/consent" element={<OAuthConsent />} />
      <Route path="/r/:token" element={<OpenResourcePage />} />
      <Route path="/baja/:token" element={<UnsubscribePage />} />
      <Route
        path="/w/:workspaceId/marketing"
        element={
          <ProtectedRoute>
            <Layout>
              <MarketingPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/recursos"
        element={
          <ProtectedRoute>
            <Layout>
              <ResourcesPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout>
              <Home />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/hoy"
        element={
          <ProtectedRoute>
            <Layout>
              <TodayPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/leads"
        element={
          <ProtectedRoute>
            <Layout>
              <LeadsPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/clientes"
        element={
          <ProtectedRoute>
            <Layout>
              <ClientsPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/oportunidades"
        element={
          <ProtectedRoute>
            <Layout>
              <OpportunitiesPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/kanban"
        element={
          <ProtectedRoute>
            <Layout>
              <KanbanPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/followups"
        element={
          <ProtectedRoute>
            <Layout>
              <FollowUpsPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/templates"
        element={
          <ProtectedRoute>
            <Layout>
              <SettingsShell>
                <TemplatesPage />
              </SettingsShell>
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/settings"
        element={
          <ProtectedRoute>
            <Layout>
              <SettingsShell>
                <BrandSettingsPage />
              </SettingsShell>
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/config"
        element={
          <ProtectedRoute>
            <Layout>
              <SettingsShell>
                <ConfigPage />
              </SettingsShell>
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/metrics"
        element={
          <ProtectedRoute>
            <Layout>
              <MetricsPage />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/w/:workspaceId/usuarios"
        element={
          <ProtectedRoute>
            <Layout>
              <SettingsShell>
                <WorkspaceUsersPage />
              </SettingsShell>
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin"
        element={
          <ProtectedRoute masterOnly>
            <Layout>
              <AdminWorkspaces />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/workspaces/:workspaceId"
        element={
          <ProtectedRoute masterOnly>
            <Layout>
              <WorkspaceSettings />
            </Layout>
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
