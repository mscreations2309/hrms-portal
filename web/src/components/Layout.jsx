import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard, CalendarCheck, Plane, Wallet, Receipt, CalendarDays, Megaphone, Users, UserCog, ClipboardCheck,
  BadgeIndianRupee, FileBarChart, Settings, Menu, X, LogOut, KeyRound, UserRound, ChevronDown, Contact, ReceiptText, UsersRound,
} from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { Avatar, cx } from './ui.jsx';
import { fullName } from '../lib/format.js';

const SELF_NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/attendance', label: 'My Attendance', icon: CalendarCheck },
  { to: '/leave', label: 'My Leave', icon: Plane },
  { to: '/payslips', label: 'Payslips', icon: Wallet },
  { to: '/expenses', label: 'Expense Claims', icon: Receipt },
  { to: '/holidays', label: 'Holidays', icon: CalendarDays },
  { to: '/announcements', label: 'Announcements', icon: Megaphone },
  { to: '/directory', label: 'Team Directory', icon: Contact },
];

const TEAM_NAV = [
  { to: '/team', label: 'My Team', icon: UsersRound, badge: 'team_pending_leaves' },
];

const ADMIN_NAV = [
  { to: '/admin/employees', label: 'Employees', icon: Users },
  { to: '/admin/attendance', label: 'Attendance', icon: ClipboardCheck },
  { to: '/admin/leaves', label: 'Leave Requests', icon: UserCog, badge: 'pending_leaves' },
  { to: '/admin/payroll', label: 'Payroll', icon: BadgeIndianRupee },
  { to: '/admin/expenses', label: 'Expense Approvals', icon: ReceiptText, badge: 'pending_expenses' },
  { to: '/admin/reports', label: 'Reports', icon: FileBarChart },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

function NavItem({ item, counts, onNavigate }) {
  const n = item.badge ? counts?.[item.badge] : 0;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) => cx(
        'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
        isActive ? 'bg-white/10 text-white' : 'text-indigo-100/80 hover:bg-white/5 hover:text-white',
      )}
    >
      <item.icon className="size-[18px] shrink-0 opacity-90" />
      <span className="flex-1 truncate">{item.label}</span>
      {n > 0 && <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] leading-none font-bold text-amber-950">{n}</span>}
    </NavLink>
  );
}

function Sidebar({ onNavigate, counts }) {
  const { settings, isAdmin, isManager } = useAuth();
  return (
    <div className="flex h-full flex-col bg-gradient-to-b from-indigo-950 via-indigo-900 to-indigo-950">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-3 px-5 py-5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-white/15 text-lg font-bold text-white ring-1 ring-white/20">
          {(settings?.company_name || 'H')[0].toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm leading-tight font-semibold break-words text-white" title={settings?.company_name}>{settings?.company_name || 'HRMS'}</p>
          <p className="text-xs text-indigo-200/70">HR Portal</p>
        </div>
      </Link>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        <div className="space-y-0.5">
          {SELF_NAV.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}
        </div>
        {isManager && !isAdmin && (
          <div>
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-indigo-300/60 uppercase">Manager</p>
            <div className="space-y-0.5">
              {TEAM_NAV.map((i) => <NavItem key={i.to} item={i} counts={counts} onNavigate={onNavigate} />)}
            </div>
          </div>
        )}
        {isAdmin && (
          <div>
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-indigo-300/60 uppercase">Administration</p>
            <div className="space-y-0.5">
              {ADMIN_NAV.map((i) => <NavItem key={i.to} item={i} counts={counts} onNavigate={onNavigate} />)}
            </div>
          </div>
        )}
      </nav>
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const k = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, []);
  const go = (to) => {
    setOpen(false);
    navigate(to);
  };
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2.5 rounded-lg py-1 pr-2 pl-1 transition hover:bg-slate-100">
        <Avatar person={user} size="sm" />
        <span className="hidden text-left sm:block">
          <span className="block max-w-40 truncate text-sm leading-tight font-medium text-slate-800">{fullName(user)}</span>
          <span className="block text-xs leading-tight text-slate-500">{user.role === 'admin' ? 'Administrator' : user.designation || (user.is_manager ? 'Manager' : 'Employee')}</span>
        </span>
        <ChevronDown className="size-4 text-slate-400" />
      </button>
      {open && (
        <div role="menu" className="animate-pop-in absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="truncate text-sm font-medium text-slate-800">{fullName(user)}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <button role="menuitem" type="button" onClick={() => go('/profile')} className="flex w-full items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            <UserRound className="size-4 text-slate-400" /> My profile
          </button>
          <button role="menuitem" type="button" onClick={() => go('/change-password')} className="flex w-full items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
            <KeyRound className="size-4 text-slate-400" /> Change password
          </button>
          <button role="menuitem" type="button" onClick={logout} className="flex w-full items-center gap-2.5 border-t border-slate-100 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { isAdmin, isManager } = useAuth();
  const location = useLocation();
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // keep sidebar approval badges fresh
  useEffect(() => {
    if (!isAdmin && !isManager) return undefined;
    let alive = true;
    const load = () => (isAdmin
      ? api.get('/admin/counts')
      : api.get('/team/counts').then((c) => ({ team_pending_leaves: c.pending_leaves }))
    ).then((c) => alive && setCounts(c)).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    window.addEventListener('hrms:counts', load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('hrms:counts', load);
    };
  }, [isAdmin, isManager, location.pathname]);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar counts={counts} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <div className="animate-pop-in absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            <button type="button" onClick={() => setOpen(false)} className="absolute top-4 right-3 z-10 rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar counts={counts} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/85 px-4 backdrop-blur sm:px-6">
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="flex-1" />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** Notify the layout that approval counts may have changed. */
export const refreshCounts = () => window.dispatchEvent(new Event('hrms:counts'));
