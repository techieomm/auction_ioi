import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import { LoadingState } from './components/broadcast/StatusState';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import TeamOwnerPage from './pages/TeamOwnerPage';
import ProjectorScreen from './pages/ProjectorScreen';
import TeamsPage from './pages/TeamsPage';
import DashboardPage from './pages/DashboardPage';

const AdminPage = lazy(() => import('./pages/AdminPage'));

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="app-shell">
          <Navbar />
          <main>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <Suspense
                      fallback={
                        <div className="container">
                          <LoadingState message="Loading Admin Control Room..." />
                        </div>
                      }
                    >
                      <AdminPage />
                    </Suspense>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team"
                element={
                  <ProtectedRoute>
                    <TeamOwnerPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/screen" element={<ProjectorScreen />} />
              <Route path="/teams" element={<TeamsPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
