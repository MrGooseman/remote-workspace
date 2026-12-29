import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { LoadingState } from '@/components/ui'
import ActivityTracker from '@/components/ActivityTracker'
import AppLayout from '@/layouts/AppLayout'
import LoginPage from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'
import HistoryPage from '@/pages/HistoryPage'
import RemoteDesktopPage from '@/pages/RemoteDesktopPage'
import OverviewPage from '@/pages/admin/OverviewPage'
import UsersPage from '@/pages/admin/UsersPage'
import ComputersPage from '@/pages/admin/ComputersPage'
import ConnectionsPage from '@/pages/admin/ConnectionsPage'
import LogsPage from '@/pages/admin/LogsPage'
import SettingsPage from '@/pages/admin/SettingsPage'
import UserSettingsPage from '@/pages/UserSettingsPage'

function HomePage() {
  const { user } = useAuth()
  return user?.role === 'admin' ? <OverviewPage /> : <DashboardPage />
}

function SettingsRoute() {
  const { user } = useAuth()
  return user?.role === 'admin' ? <SettingsPage /> : <UserSettingsPage />
}

function Protected({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center"><LoadingState text="Проверяем сессию…" /></div>
  if (!user) return <Navigate to="/login" replace />
  if (adminOnly && user.role !== 'admin') return <Navigate to="/app" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <>
    <ActivityTracker />
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Navigate to="/app" replace />} />
      <Route element={<Protected><AppLayout /></Protected>}>
        <Route path="/app" element={<HomePage />} />
        <Route path="/app/history" element={<HistoryPage />} />
        <Route path="/app/users" element={<Protected adminOnly><UsersPage /></Protected>} />
        <Route path="/app/computers" element={<Protected adminOnly><ComputersPage /></Protected>} />
        <Route path="/app/connections" element={<Protected adminOnly><ConnectionsPage /></Protected>} />
        <Route path="/app/logs" element={<Protected adminOnly><LogsPage /></Protected>} />
        <Route path="/app/settings" element={<SettingsRoute />} />
      </Route>
      <Route path="/desktop/:computerId" element={<Protected><RemoteDesktopPage /></Protected>} />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
    </>
  )
}
