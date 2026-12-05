import { Link, useNavigate } from 'react-router-dom';
import {
  Users, UserCheck, Palmtree, ClipboardList, Receipt, Cake, Award, CalendarDays, Megaphone, Pin, Home, ArrowRight, Plane, AlertCircle,
} from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtDate, fmtMonth, fmtMoney, fmtTime, fmtDateRange, fmtDays, fullName, greeting, relativeDay } from '../lib/format.js';
import { Avatar, Badge, Card, EmptyState, ErrorState, PageLoader, StatCard, StatusBadge, cx } from '../components/ui.jsx';
import ClockCard from '../components/ClockCard.jsx';
import LeaveBalances from '../components/LeaveBalances.jsx';

const CODE_LABEL = {
  P: ['Present', 'green'], HD: ['Half day', 'amber'], A: ['Absent', 'red'], L: ['On leave', 'blue'], LH: ['Half-day leave', 'blue'],
  U: ['Unpaid leave', 'slate'], UH: ['Half unpaid', 'slate'], H: ['Holiday', 'violet'], W: ['Weekly off', 'gray'], T: ['Not checked in', 'amber'],
  M: ['Not marked', 'amber'], F: ['—', 'gray'], N: ['—', 'gray'],
};

function AdminPanel({ a, onLeave, settings }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Active employees" value={a.headcount} icon={Users} onClick={() => navigate('/admin/employees')} />
        <StatCard label="Checked in today" value={`${a.present_today}/${a.headcount}`} icon={UserCheck} tone="green"
          hint={a.wfh_today ? `${a.wfh_today} working from home` : undefined} onClick={() => navigate('/admin/attendance')} />
        <StatCard label="Leave requests" value={a.pending_leaves} icon={ClipboardList} tone="amber" hint="awaiting approval" onClick={() => navigate('/admin/leaves')} />
        <StatCard label="Expense claims" value={a.pending_expenses} icon={Receipt} tone="violet" hint="awaiting approval" onClick={() => navigate('/admin/expenses')} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Today's attendance" subtitle={`${a.present_today} checked in · ${onLeave.length} on leave · ${a.not_checked_in.length} not checked in`}
          actions={<Link to="/admin/attendance" className="text-sm font-medium text-brand-600 hover:text-brand-700">Manage</Link>} padded={false}>
          {a.today_attendance.length === 0 ? (
            <EmptyState compact title="No employees yet" description="Add your team to start tracking attendance." />
          ) : (
            <ul className="max-h-[22rem] divide-y divide-slate-100 overflow-y-auto">
              {a.today_attendance.map((r) => {
                const [label, color] = CODE_LABEL[r.code] || ['—', 'gray'];
                return (
                  <li key={r.employee.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Avatar person={r.employee} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">{fullName(r.employee)}</p>
                      <p className="truncate text-xs text-slate-500">{r.employee.designation || '—'}</p>
                    </div>
                    {r.attendance?.check_in && (
                      <span className="hidden text-xs text-slate-500 sm:inline">
                        {fmtTime(r.attendance.check_in)}{r.attendance.check_out ? ` – ${fmtTime(r.attendance.check_out)}` : ''}
                      </span>
                    )}
                    {r.attendance?.work_mode === 'wfh' && <Badge color="cyan"><Home className="size-3" /> WFH</Badge>}
                    <Badge color={color}>{label}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Team by department" padded={false}>
            {a.departments.length === 0 ? <EmptyState compact title="No data" /> : (
              <ul className="space-y-3 p-5">
                {a.departments.map((d) => (
                  <li key={d.name}>
                    <div className="mb-1 flex justify-between text-sm"><span className="text-slate-700">{d.name}</span><span className="font-medium text-slate-900">{d.count}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${(d.count / Math.max(a.headcount, 1)) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Last payroll" padded>
            {a.last_payroll ? (
              <Link to={`/admin/payroll?month=${a.last_payroll.month}`} className="block">
                <p className="text-sm text-slate-500">{fmtMonth(a.last_payroll.month)} · {a.last_payroll.count} payslips</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{fmtMoney(a.last_payroll.net, settings?.currency, { decimals: false })}</p>
                <p className="mt-1 text-xs text-slate-400">Net pay disbursed</p>
              </Link>
            ) : (
              <p className="text-sm text-slate-500">No payroll published yet. <Link to="/admin/payroll" className="font-medium text-brand-600">Run payroll</Link></p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function TeamPanel({ t }) {
  const navigate = useNavigate();
  const count = (codes) => t.today.filter((r) => codes.includes(r.code)).length;
  return (
    <Card title="My team today" subtitle={`${t.size} direct report${t.size === 1 ? '' : 's'}`}
      actions={<Link to="/team" className="text-sm font-medium text-brand-600 hover:text-brand-700">Open My Team</Link>}>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Leave to approve" value={t.pending_leaves} icon={ClipboardList} tone="amber" onClick={() => navigate('/team')} />
        <StatCard label="Present" value={count(['P', 'HD'])} icon={UserCheck} tone="green" />
        <StatCard label="On leave" value={count(['L', 'LH', 'U', 'UH'])} icon={Palmtree} tone="cyan" />
        <StatCard label="Not checked in" value={count(['T', 'M'])} icon={AlertCircle} tone="rose" />
      </div>
      <div className="flex flex-wrap gap-2">
        {t.today.map((r) => {
          const [label, color] = CODE_LABEL[r.code] || ['—', 'gray'];
          return (
            <div key={r.employee.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
              <Avatar person={r.employee} size="sm" />
              <span className="font-medium text-slate-800">{fullName(r.employee)}</span>
              <Badge color={color}>{label}</Badge>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const { user, settings, isAdmin } = useAuth();
  const { data, loading, error, reload } = useApi('/dashboard');
  useDocumentTitle('Dashboard', settings?.company_name);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: settings?.timezone, hour: '2-digit', hourCycle: 'h23' }).format(new Date());

  if (loading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{greeting(time)}, {user.first_name} 👋</h1>
        <p className="mt-1 text-sm text-slate-500">Here's what's happening at {settings?.company_name} today.</p>
      </div>

      {isAdmin && data.admin && <AdminPanel a={data.admin} onLeave={data.on_leave_today} settings={settings} />}
      {!isAdmin && data.team && <TeamPanel t={data.team} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <ClockCard onChange={reload} />
          <Card title="Upcoming holidays" actions={<Link to="/holidays" className="text-sm font-medium text-brand-600 hover:text-brand-700">View all</Link>} padded={false}>
            {data.upcoming_holidays.length === 0 ? (
              <EmptyState compact icon={CalendarDays} title="No upcoming holidays" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.upcoming_holidays.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="flex size-11 shrink-0 flex-col items-center justify-center rounded-lg bg-violet-50 text-violet-700">
                      <span className="text-[10px] leading-none font-semibold uppercase">{fmtDate(h.date).split(' ')[1]}</span>
                      <span className="text-base leading-tight font-bold">{h.date.slice(8)}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{h.name}</p>
                      <p className="text-xs text-slate-500">{relativeDay(h.date, data.today)}{h.optional ? ' · Optional' : ''}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title={`My leave balance · ${data.today.slice(0, 4)}`} actions={<Link to="/leave" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">Apply leave <ArrowRight className="size-3.5" /></Link>}>
            <LeaveBalances balances={data.my_balances} compact />
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card title="Who's away today" padded={false}>
              {data.on_leave_today.length === 0 ? (
                <EmptyState compact icon={Palmtree} title="Everyone's in today" />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.on_leave_today.map((l) => (
                    <li key={l.employee_id} className="flex items-center gap-3 px-5 py-2.5">
                      <Avatar person={l} size="sm" />
                      <p className="flex-1 truncate text-sm text-slate-800">{fullName(l)}</p>
                      <Badge color="blue">{l.half_day ? 'Half day' : l.leave_type}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Celebrations" subtitle="Next 30 days" padded={false}>
              {data.celebrations.length === 0 ? (
                <EmptyState compact icon={Cake} title="No birthdays or anniversaries soon" />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.celebrations.map((c) => (
                    <li key={`${c.kind}-${c.employee_id}-${c.date}`} className="flex items-center gap-3 px-5 py-2.5">
                      <div className={cx('flex size-8 items-center justify-center rounded-full', c.kind === 'birthday' ? 'bg-pink-50 text-pink-600' : 'bg-amber-50 text-amber-600')}>
                        {c.kind === 'birthday' ? <Cake className="size-4" /> : <Award className="size-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.kind === 'birthday' ? 'Birthday' : `${c.years} year${c.years > 1 ? 's' : ''} at work`}</p>
                      </div>
                      <span className={cx('text-xs font-medium', c.date === data.today ? 'text-pink-600' : 'text-slate-500')}>{relativeDay(c.date, data.today)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card title="Announcements" actions={<Link to="/announcements" className="text-sm font-medium text-brand-600 hover:text-brand-700">View all</Link>} padded={false}>
            {data.announcements.length === 0 ? (
              <EmptyState compact icon={Megaphone} title="No announcements yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.announcements.map((a) => (
                  <li key={a.id} className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      {a.pinned ? <Pin className="size-3.5 text-amber-500" /> : null}
                      <p className="font-medium text-slate-800">{a.title}</p>
                    </div>
                    {a.body && <p className="mt-1 line-clamp-2 text-sm whitespace-pre-line text-slate-600">{a.body}</p>}
                    <p className="mt-1.5 text-xs text-slate-400">{a.author ? `${a.author} · ` : ''}{fmtDate(a.created_at.slice(0, 10))}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="My recent leave requests" actions={<Link to="/leave" className="text-sm font-medium text-brand-600 hover:text-brand-700">View all</Link>} padded={false}>
            {data.my_recent_leaves.length === 0 ? (
              <EmptyState compact icon={Plane} title="No leave requests yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.my_recent_leaves.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-800">{l.leave_type}</p>
                      <p className="text-xs text-slate-500">{fmtDateRange(l.start_date, l.end_date)} · {l.half_day ? 'Half day' : fmtDays(l.days)}</p>
                    </div>
                    <StatusBadge status={l.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {isAdmin && data.admin?.not_checked_in?.length > 0 && data.admin.headcount > 0 && (
        <p className="flex items-center gap-2 text-xs text-slate-400"><AlertCircle className="size-3.5" /> Not checked in yet: {data.admin.not_checked_in.map(fullName).join(', ')}</p>
      )}
    </div>
  );
}
