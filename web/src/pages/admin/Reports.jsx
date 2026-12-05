import { useState } from 'react';
import { Users, CalendarCheck, Plane, BadgeIndianRupee, Download, Database } from 'lucide-react';
import { download } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useDocumentTitle } from '../../lib/hooks.js';
import { Button, Card, MonthPicker, PageHeader, useToast } from '../../components/ui.jsx';

export default function Reports() {
  const { settings, today } = useAuth();
  useDocumentTitle('Reports', settings?.company_name);
  const toast = useToast();
  const [attMonth, setAttMonth] = useState(today.slice(0, 7));
  const [payMonth, setPayMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [busy, setBusy] = useState('');
  const get = async (key, url, name) => {
    setBusy(key);
    try {
      await download(url, name);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  const reports = [
    { key: 'emp', icon: Users, title: 'Employee master', desc: 'All employees with job, bank, statutory and salary details.',
      control: null, run: () => get('emp', '/admin/reports/employees.csv', 'employees.csv') },
    { key: 'att', icon: CalendarCheck, title: 'Attendance register', desc: 'Day-wise status for every employee with monthly totals and LOP days.',
      control: <MonthPicker value={attMonth} onChange={setAttMonth} max={today.slice(0, 7)} />, run: () => get('att', `/admin/reports/attendance.csv?month=${attMonth}`, `attendance-${attMonth}.csv`) },
    { key: 'leave', icon: Plane, title: 'Leave report', desc: 'Every leave request in the year with type, days, status and notes.',
      control: (
        <select className="input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
          {[0, 1, 2, 3, 4].map((i) => Number(today.slice(0, 4)) + 1 - i).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      ),
      run: () => get('leave', `/admin/reports/leaves.csv?year=${year}`, `leaves-${year}.csv`) },
    { key: 'pay', icon: BadgeIndianRupee, title: 'Payroll / bank transfer sheet', desc: 'Earnings, deductions, net pay and bank details for a month.',
      control: <MonthPicker value={payMonth} onChange={setPayMonth} max={today.slice(0, 7)} />, run: () => get('pay', `/admin/reports/payroll.csv?month=${payMonth}`, `payroll-${payMonth}.csv`) },
    { key: 'db', icon: Database, title: 'Full database backup', desc: 'Complete backup of all HR data. Keep it safe — it contains personal and salary information.',
      control: null, run: () => get('db', '/admin/backup', 'hrms-backup.db') },
  ];
  return (
    <div>
      <PageHeader title="Reports" subtitle="Download CSV files that open in Excel or Google Sheets." />
      <div className="grid gap-4 md:grid-cols-2">
        {reports.map((r) => (
          <Card key={r.key}>
            <div className="flex gap-4">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><r.icon className="size-5" /></div>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-slate-900">{r.title}</h2>
                <p className="mt-0.5 text-sm text-slate-500">{r.desc}</p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {r.control}
                  <Button variant="secondary" icon={Download} loading={busy === r.key} onClick={r.run}>Download</Button>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
