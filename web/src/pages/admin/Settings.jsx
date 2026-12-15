import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Trash2, Download, Upload, ShieldCheck, Database, History, CloudUpload, AlertTriangle } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { LEAVE_COLORS, WEEKDAYS_LONG, fmtDateTime } from '../../lib/format.js';
import {
  Alert, Badge, Button, Card, EmptyState, ErrorState, IconButton, Input, Modal, PageHeader, PageLoader, Select, TableWrap, Tabs, Textarea, Toggle,
  useConfirm, useToast, cx,
} from '../../components/ui.jsx';

const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Kathmandu', 'Asia/Dhaka', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];

function CompanyTab({ s, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState(s);
  const [busy, setBusy] = useState(false);
  const b = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((x) => ({ ...x, [k]: e.target.value })) });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.put('/admin/settings', {
        company_name: v.company_name, company_address: v.company_address, company_email: v.company_email, company_phone: v.company_phone,
        currency: v.currency, timezone: v.timezone,
      });
      onSaved(r);
      toast.success('Company details saved');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  const tzs = TIMEZONES.includes(v.timezone) ? TIMEZONES : [v.timezone, ...TIMEZONES];
  return (
    <form onSubmit={save}>
      <Card title="Company details" subtitle="Shown on payslips and across the portal.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Company name" required {...b('company_name')} />
          <Input label="Company email" type="email" {...b('company_email')} />
          <Input label="Phone" {...b('company_phone')} />
          <Select label="Currency" {...b('currency')}>
            {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Textarea label="Address" className="sm:col-span-2" rows={3} {...b('company_address')} />
          <Select label="Timezone" hint="Used for 'today', check-in times and payroll months" {...b('timezone')}>
            {tzs.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </div>
        <div className="mt-6 flex justify-end"><Button type="submit" loading={busy}>Save changes</Button></div>
      </Card>
    </form>
  );
}

function WorkTab({ s, onSaved }) {
  const toast = useToast();
  const [days, setDays] = useState(new Set(s.working_days.split(',').filter(Boolean).map(Number)));
  const [start, setStart] = useState(s.office_start_time);
  const [lop, setLop] = useState(s.lop_on_missing_attendance === 'true');
  const [cats, setCats] = useState(s.expense_categories.split(',').join(', '));
  const [busy, setBusy] = useState(false);
  const toggle = (d) => setDays((x) => {
    const n = new Set(x);
    if (n.has(d)) n.delete(d);
    else n.add(d);
    return n;
  });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.put('/admin/settings', { working_days: [...days], office_start_time: start, lop_on_missing_attendance: lop, expense_categories: cats });
      onSaved(r);
      toast.success('Work rules saved');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <Card title="Working week" subtitle="Non-working days are weekly offs: they are not counted as leave and not expected for attendance.">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} type="button" onClick={() => toggle(d)} aria-pressed={days.has(d)}
              className={cx('rounded-lg border px-3.5 py-2 text-sm font-medium transition', days.has(d) ? 'border-brand-500 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50')}>
              {WEEKDAYS_LONG[d].slice(0, 3)}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">Changing this affects how leave days are counted for new requests and how future payroll treats absences.</p>
      </Card>
      <Card title="Attendance">
        <div className="space-y-5">
          <Input label="Office start time" type="time" className="max-w-xs" value={start} onChange={(e) => setStart(e.target.value)} hint="Check-ins after this time are highlighted as late" />
          <Toggle checked={lop} onChange={setLop} label="Deduct pay for days without attendance"
            description="When on, past working days with no check-in and no leave count as loss of pay. When off, only days marked Absent or unpaid leave are deducted (recommended for small teams)." />
        </div>
      </Card>
      <Card title="Expense categories">
        <Input label="Categories" hint="Comma-separated, e.g. Travel, Food, Internet" value={cats} onChange={(e) => setCats(e.target.value)} />
      </Card>
      <div className="flex justify-end"><Button type="submit" loading={busy}>Save changes</Button></div>
    </form>
  );
}

function LeaveTypesTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi('/leave-types');
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const body = { ...edit, annual_quota: Number(edit.annual_quota) || 0 };
      if (edit.id) await api.put(`/admin/leave-types/${edit.id}`, body);
      else await api.post('/admin/leave-types', body);
      toast.success('Leave type saved');
      setEdit(null);
      reload();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (t) => {
    if (!(await confirm({ title: `Delete ${t.name}?`, message: 'This cannot be undone.', danger: true, confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/admin/leave-types/${t.id}`);
      toast.success('Leave type deleted');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <Card title="Leave types" subtitle="Annual quota applies per calendar year. Use balance adjustments on an employee for carry-forward or proration."
      actions={<Button size="sm" icon={Plus} onClick={() => { setErr(''); setEdit({ name: '', code: '', annual_quota: 0, is_paid: true, active: true, color: 'blue' }); }}>Add leave type</Button>} padded={false}>
      {loading ? <PageLoader /> : (
        <TableWrap>
          <table className="table-base">
            <thead><tr><th>Name</th><th>Code</th><th>Days / year</th><th>Paid</th><th>Status</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((t) => (
                <tr key={t.id}>
                  <td><span className={cx('mr-2 inline-block size-2.5 rounded-full', (LEAVE_COLORS[t.color] || LEAVE_COLORS.blue).bg)} /><span className="font-medium">{t.name}</span></td>
                  <td className="font-mono text-xs">{t.code}</td>
                  <td>{t.is_paid ? t.annual_quota : <span className="text-slate-400">Unlimited</span>}</td>
                  <td>{t.is_paid ? <Badge color="green">Paid</Badge> : <Badge>Unpaid (LOP)</Badge>}</td>
                  <td>{t.active ? <Badge color="green" dot>Active</Badge> : <Badge dot>Inactive</Badge>}</td>
                  <td className="text-right whitespace-nowrap">
                    <IconButton icon={Pencil} label="Edit" onClick={() => { setErr(''); setEdit({ ...t, is_paid: !!t.is_paid, active: !!t.active }); }} />
                    <IconButton icon={Trash2} label="Delete" variant="danger-ghost" onClick={() => remove(t)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit leave type' : 'Add leave type'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" form="lt-form" loading={busy}>Save</Button></>}>
        {edit && (
          <form id="lt-form" onSubmit={save} className="space-y-4">
            {err && <Alert type="error">{err}</Alert>}
            <div className="grid grid-cols-3 gap-3">
              <Input label="Name" required className="col-span-2" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              <Input label="Code" required maxLength={10} value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} />
            </div>
            <Toggle checked={edit.is_paid} onChange={(c) => setEdit({ ...edit, is_paid: c })} label="Paid leave" description="Unpaid leave has no quota and is deducted from salary." />
            {edit.is_paid && <Input label="Days per year" type="number" min="0" max="365" step="0.5" value={edit.annual_quota} onChange={(e) => setEdit({ ...edit, annual_quota: e.target.value })} />}
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">Colour</p>
              <div className="flex gap-2">
                {Object.keys(LEAVE_COLORS).map((c) => (
                  <button key={c} type="button" aria-label={c} aria-pressed={edit.color === c} onClick={() => setEdit({ ...edit, color: c })}
                    className={cx('size-7 rounded-full transition', LEAVE_COLORS[c].bg, edit.color === c ? 'ring-2 ring-slate-900 ring-offset-2' : 'opacity-70 hover:opacity-100')} />
                ))}
              </div>
            </div>
            <Toggle checked={edit.active} onChange={(c) => setEdit({ ...edit, active: c })} label="Active" description="Inactive types cannot be applied for but keep their history." />
          </form>
        )}
      </Modal>
    </Card>
  );
}

function DepartmentsTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi('/departments');
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null);
  const add = async (e) => {
    e.preventDefault();
    try {
      await api.post('/admin/departments', { name });
      setName('');
      reload();
      toast.success('Department added');
    } catch (err) {
      toast.error(err);
    }
  };
  const rename = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/admin/departments/${edit.id}`, { name: edit.name });
      setEdit(null);
      reload();
    } catch (err) {
      toast.error(err);
    }
  };
  const remove = async (d) => {
    if (!(await confirm({ title: `Delete ${d.name}?`, message: 'Departments with employees cannot be deleted.', danger: true, confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/admin/departments/${d.id}`);
      reload();
      toast.success('Department deleted');
    } catch (err) {
      toast.error(err);
    }
  };
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <Card title="Departments" padded={false}>
      <form onSubmit={add} className="flex gap-2 border-b border-slate-100 p-4">
        <input className="input" placeholder="New department name" value={name} onChange={(e) => setName(e.target.value)} aria-label="New department name" />
        <Button type="submit" icon={Plus} disabled={!name.trim()}>Add</Button>
      </form>
      {loading ? <PageLoader /> : !data.length ? <EmptyState compact title="No departments" /> : (
        <ul className="divide-y divide-slate-100">
          {data.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-5 py-2.5">
              {edit?.id === d.id ? (
                <form onSubmit={rename} className="flex flex-1 gap-2">
                  <input className="input" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Department name" />
                  <Button type="submit" size="sm">Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
                </form>
              ) : (
                <>
                  <span className="flex-1 font-medium text-slate-800">{d.name}</span>
                  <span className="text-sm text-slate-500">{d.employee_count} {d.employee_count === 1 ? 'person' : 'people'}</span>
                  <IconButton icon={Pencil} label="Rename" onClick={() => setEdit({ id: d.id, name: d.name })} />
                  <IconButton icon={Trash2} label="Delete" variant="danger-ghost" onClick={() => remove(d)} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CloudBackupCard() {
  const toast = useToast();
  const { data, setData, reload } = useApi('/admin/cloud-backup');
  const [busy, setBusy] = useState(false);
  if (!data?.enabled) return null;
  const saveNow = async () => {
    setBusy(true);
    try {
      setData(await api.post('/admin/cloud-backup'));
      toast.success('Saved to cloud backup');
    } catch (e) {
      toast.error(e);
      reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Cloud backup" subtitle={`Encrypted copies are saved to the private GitHub repository ${data.repo} about a minute after every change.`}
      actions={<Button size="sm" variant="secondary" icon={CloudUpload} loading={busy} onClick={saveNow}>Save now</Button>}>
      {data.last_error ? (
        <p className="flex items-start gap-2 text-sm text-rose-700"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> Last attempt failed: {data.last_error}</p>
      ) : (
        <p className="flex items-center gap-2 text-sm text-slate-700">
          <ShieldCheck className="size-4 text-emerald-500" />
          {data.last_saved_at ? <>Last saved {fmtDateTime(data.last_saved_at)}</> : data.restored_from ? 'Up to date (restored at start-up)' : 'No changes to save yet'}
          {data.pending && <span className="text-amber-600">· saving shortly…</span>}
        </p>
      )}
    </Card>
  );
}

function DataTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { logout } = useAuth();
  const backups = useApi('/admin/backups');
  const fileRef = useRef(null);
  const [busy, setBusy] = useState('');
  const doBackup = async () => {
    setBusy('dl');
    try {
      await download('/admin/backup', 'hrms-backup.db');
      toast.success('Backup downloaded. Store it somewhere safe.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  const restore = async (file) => {
    if (!file) return;
    const ok = await confirm({
      title: 'Restore from backup?', danger: true, confirmLabel: 'Replace all data',
      message: <>All current data will be <strong>replaced</strong> with the contents of <em>{file.name}</em>. A safety copy of the current data is saved on the server first. You will be signed out.</>,
    });
    fileRef.current.value = '';
    if (!ok) return;
    setBusy('restore');
    try {
      await api.post('/admin/restore', await file.arrayBuffer());
      toast.success('Backup restored. Please sign in again.');
      setTimeout(() => logout().finally(() => window.location.assign('/login')), 800);
    } catch (e) {
      toast.error(e);
      setBusy('');
    }
  };
  const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="space-y-6">
      <CloudBackupCard />
      <Card title="Backup & restore">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-5">
            <Download className="size-6 text-brand-600" />
            <p className="mt-3 font-semibold text-slate-900">Download a backup</p>
            <p className="mt-1 text-sm text-slate-500">A single file with all employees, attendance, leave, payroll and settings. We recommend downloading one every month.</p>
            <Button className="mt-4" icon={Download} loading={busy === 'dl'} onClick={doBackup}>Download backup</Button>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-5">
            <Upload className="size-6 text-rose-600" />
            <p className="mt-3 font-semibold text-slate-900">Restore from a backup</p>
            <p className="mt-1 text-sm text-slate-500">Replace all current data with a backup file (.db). Use this when moving to a new server or recovering from a mistake.</p>
            <input ref={fileRef} type="file" accept=".db,.sqlite,application/octet-stream" className="hidden" onChange={(e) => restore(e.target.files?.[0])} />
            <Button className="mt-4" variant="secondary" icon={Upload} loading={busy === 'restore'} onClick={() => fileRef.current?.click()}>Choose backup file…</Button>
          </div>
        </div>
      </Card>
      <Card title="Automatic server backups" subtitle="A copy is saved on the server every day and kept for 30 days." padded={false}>
        {backups.loading ? <PageLoader /> : !backups.data?.length ? <EmptyState compact icon={Database} title="No automatic backups yet" /> : (
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {backups.data.map((b) => (
              <li key={b.name} className="flex items-center gap-3 px-5 py-2 text-sm">
                <ShieldCheck className="size-4 text-emerald-500" />
                <span className="flex-1 font-mono text-xs text-slate-700">{b.name}</span>
                <span className="text-xs text-slate-500">{fmtSize(b.size)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const ACTION_LABELS = {
  'setup.completed': 'Completed setup', 'demo.loaded': 'Loaded demo data', 'backup.cloud_saved': 'Saved cloud backup', 'employee.created': 'Added employee', 'employee.updated': 'Updated employee', 'employee.deactivated': 'Deactivated employee',
  'employee.reactivated': 'Reactivated employee', 'employee.password_reset': 'Reset password for', 'salary.updated': 'Updated salary for',
  'auth.password_changed': 'Changed own password', 'attendance.edited': 'Edited attendance', 'attendance.deleted': 'Cleared attendance',
  'leave.applied': 'Applied for leave', 'leave.cancelled': 'Cancelled leave', 'leave.approved': 'Approved leave', 'leave.rejected': 'Rejected leave',
  'leave.recorded': 'Recorded leave', 'leave.adjusted': 'Adjusted leave balance', 'leave.adjustment_deleted': 'Removed leave adjustment',
  'leave_type.created': 'Created leave type', 'leave_type.updated': 'Updated leave type', 'leave_type.deleted': 'Deleted leave type',
  'payroll.generated': 'Calculated payroll', 'payroll.published': 'Published payroll', 'payslip.edited': 'Adjusted payslip', 'payslip.published': 'Published payslip',
  'payslip.unpublished': 'Unpublished payslip', 'payslip.deleted': 'Deleted payslip', 'expense.submitted': 'Submitted expense', 'expense.approved': 'Approved expense',
  'expense.rejected': 'Rejected expense', 'expense.paid': 'Marked expense paid', 'holiday.created': 'Added holiday', 'holiday.deleted': 'Deleted holiday',
  'announcement.created': 'Posted announcement', 'department.created': 'Added department', 'department.deleted': 'Deleted department',
  'settings.updated': 'Updated settings', 'backup.downloaded': 'Downloaded backup', 'backup.restored': 'Restored backup',
};

function ActivityTab() {
  const [limit, setLimit] = useState(100);
  const { data, loading, error, reload } = useApi(`/admin/activity?limit=${limit}`);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <Card title="Activity log" subtitle="A record of important changes made in the portal." padded={false}>
      {loading && !data ? <PageLoader /> : !data?.length ? <EmptyState compact icon={History} title="No activity yet" /> : (
        <>
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap text-slate-500">{fmtDateTime(a.created_at)}</td>
                    <td className="whitespace-nowrap">{a.actor || '—'}</td>
                    <td className="whitespace-nowrap">{ACTION_LABELS[a.action] || a.action}</td>
                    <td className="max-w-xs truncate text-slate-500" title={a.details}>{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {data.length >= limit && <div className="border-t border-slate-100 p-3 text-center"><Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + 200)}>Load more</Button></div>}
        </>
      )}
    </Card>
  );
}

export default function SettingsPage() {
  const { settings: pub, setSettings } = useAuth();
  useDocumentTitle('Settings', pub?.company_name);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'company';
  const { data, setData, loading, error, reload } = useApi('/admin/settings');
  const onSaved = (s) => {
    setData(s);
    setSettings(s);
  };
  return (
    <div>
      <PageHeader title="Settings" subtitle="Configure your company, work rules, leave policy and data." />
      <Tabs value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={[
        { value: 'company', label: 'Company' }, { value: 'work', label: 'Work rules' }, { value: 'leave', label: 'Leave types' },
        { value: 'departments', label: 'Departments' }, { value: 'data', label: 'Backup & data' }, { value: 'activity', label: 'Activity log' },
      ]} />
      {error ? <ErrorState error={error} onRetry={reload} /> : loading || !data ? <PageLoader /> : (
        <>
          {tab === 'company' && <CompanyTab s={data} onSaved={onSaved} />}
          {tab === 'work' && <WorkTab s={data} onSaved={onSaved} />}
          {tab === 'leave' && <LeaveTypesTab />}
          {tab === 'departments' && <DepartmentsTab />}
          {tab === 'data' && <DataTab />}
          {tab === 'activity' && <ActivityTab />}
        </>
      )}
    </div>
  );
}
