import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout, PublicLayout } from './components/Layout';
import { Loading } from './components/ui';
import Landing from './pages/Landing';
import Analyzer from './pages/Analyzer';
import Pricing from './pages/Pricing';
import Legal, { Methodology } from './pages/Legal';
import { ForgotPassword, Invite, Login, ResetPassword, Signup, VerifyEmail } from './pages/AuthPages';
import Dashboard from './pages/app/Dashboard';
import Audits from './pages/app/Audits';
import AuditDetail from './pages/app/AuditDetail';
import Optimization from './pages/app/Optimization';
import Batches from './pages/app/Batches';
import Competitors from './pages/app/Competitors';
import SchemaStudio from './pages/app/SchemaStudio';
import EvaluationCenter from './pages/app/EvaluationCenter';
import Monitoring from './pages/app/Monitoring';
import Collectors from './pages/app/Collectors';
import Reports from './pages/app/Reports';
import Billing from './pages/app/Billing';
import Team from './pages/app/Team';
import Settings from './pages/app/Settings';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading text="Checking session…" />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/analyzer" element={<Analyzer />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/methodology" element={<Methodology />} />
            <Route path="/legal" element={<Legal />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/invite" element={<Invite />} />
          </Route>
          <Route path="/app" element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="audits" element={<Audits />} />
            <Route path="audits/:id" element={<AuditDetail />} />
            <Route path="optimize" element={<Optimization />} />
            <Route path="batches" element={<Batches />} />
            <Route path="competitors" element={<Competitors />} />
            <Route path="schemas" element={<SchemaStudio />} />
            <Route path="evaluations" element={<EvaluationCenter />} />
            <Route path="monitoring" element={<Monitoring />} />
            <Route path="collectors" element={<Collectors />} />
            <Route path="reports" element={<Reports />} />
            <Route path="billing" element={<Billing />} />
            <Route path="team" element={<Team />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
