import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { ToastProvider, ConfirmProvider, PageLoader } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Login from './pages/Login.jsx';
import Setup from './pages/Setup.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import Dashboard from './pages/Dashboard.jsx';
import MyAttendance from './pages/MyAttendance.jsx';
import MyLeave from './pages/MyLeave.jsx';
import Payslips from './pages/Payslips.jsx';
import PayslipView from './pages/PayslipView.jsx';
import Expenses from './pages/Expenses.jsx';
import Holidays from './pages/Holidays.jsx';
import Announcements from './pages/Announcements.jsx';
import Directory from './pages/Directory.jsx';
import Profile from './pages/Profile.jsx';
import NotFound from './pages/NotFound.jsx';
import Team from './pages/Team.jsx';
import Employees from './pages/admin/Employees.jsx';
import EmployeeForm from './pages/admin/EmployeeForm.jsx';
import EmployeeDetail from './pages/admin/EmployeeDetail.jsx';
import AdminAttendance from './pages/admin/Attendance.jsx';
import AdminLeaves from './pages/admin/Leaves.jsx';
import Payroll from './pages/admin/Payroll.jsx';
import AdminExpenses from './pages/admin/Expenses.jsx';
import Reports from './pages/admin/Reports.jsx';
import SettingsPage from './pages/admin/Settings.jsx';

function RequireAuth({ children, admin = false, manager = false }) {
  const { user, isAdmin, isManager, needsSetup } = useAuth();
  const location = useLocation();
  if (needsSetup) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  if (admin && !isAdmin) return <Navigate to="/" replace />;
  if (manager && !isManager) return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  const { loading, user, needsSetup } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center"><PageLoader /></div>;
  return (
    <Routes>
      <Route path="/setup" element={needsSetup ? <Setup /> : <Navigate to="/" replace />} />
      <Route path="/login" element={needsSetup ? <Navigate to="/setup" replace /> : user ? <Navigate to={user.must_change_password ? '/change-password' : '/'} replace /> : <Login />} />
      <Route path="/change-password" element={user ? <ChangePassword /> : <Navigate to="/login" replace />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="attendance" element={<MyAttendance />} />
        <Route path="leave" element={<MyLeave />} />
        <Route path="payslips" element={<Payslips />} />
        <Route path="payslips/:id" element={<PayslipView />} />
        <Route path="expenses" element={<Expenses />} />
        <Route path="holidays" element={<Holidays />} />
        <Route path="announcements" element={<Announcements />} />
        <Route path="directory" element={<Directory />} />
        <Route path="profile" element={<Profile />} />
        <Route path="team" element={<RequireAuth manager><Team /></RequireAuth>} />
        <Route path="admin/employees" element={<RequireAuth admin><Employees /></RequireAuth>} />
        <Route path="admin/employees/new" element={<RequireAuth admin><EmployeeForm /></RequireAuth>} />
        <Route path="admin/employees/:id" element={<RequireAuth admin><EmployeeDetail /></RequireAuth>} />
        <Route path="admin/employees/:id/edit" element={<RequireAuth admin><EmployeeForm /></RequireAuth>} />
        <Route path="admin/attendance" element={<RequireAuth admin><AdminAttendance /></RequireAuth>} />
        <Route path="admin/leaves" element={<RequireAuth admin><AdminLeaves /></RequireAuth>} />
        <Route path="admin/payroll" element={<RequireAuth admin><Payroll /></RequireAuth>} />
        <Route path="admin/expenses" element={<RequireAuth admin><AdminExpenses /></RequireAuth>} />
        <Route path="admin/reports" element={<RequireAuth admin><Reports /></RequireAuth>} />
        <Route path="admin/settings" element={<RequireAuth admin><SettingsPage /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
