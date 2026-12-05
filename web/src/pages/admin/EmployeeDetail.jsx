import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, KeyRound, UserX, UserCheck, Plus, Trash2, Mail, Phone } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { fmtDate, fmtDateTime, fmtMoney, fmtDateRange, fmtDays, fullName, EMPLOYMENT_TYPES } from '../../lib/format.js';
import {
  Alert, Avatar, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, IconButton, Input, Modal, PageLoader, Select, StatusBadge,
  TableWrap, Tabs, Toggle, useConfirm, useToast,
} from '../../components/ui.jsx';
import TempPasswordModal from '../../components/TempPasswordModal.jsx';
import LeaveBalances from '../../components/LeaveBalances.jsx';

function SalaryTab({ id, currency }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(`/employees/${id}/salary`);
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setV({ ...data, pf_applicable: !!data.pf_applicable });
  }, [data]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !v) return <PageLoader />;
  const n = (k) => Number(v[k]) || 0;
  const gross = n('basic') + n('hra') + n('special_allowance') + n('other_allowance');
  const pf = v.pf_applicable ? Math.round(0.12 * Math.min(n('basic'), 15000)) : 0;
  const ded = pf + n('professional_tax') + n('tds') + n('other_deduction');
  const money = (k, label, hint) => (
    <Input label={label} hint={hint} type="number" min="0" step="0.01" inputMode="decimal" value={v[k]}
      onChange={(e) => setV((s) => ({ ...s, [k]: e.target.value }))} />
  );
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries(v).map(([k, val]) => [k, k === 'pf_applicable' ? val : Number(val) || 0]));
      await api.put(`/employees/${id}/salary`, body);
      toast.success('Salary structure saved');
      reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card title="Monthly earnings" subtitle="Full-month amounts. Payroll prorates them for loss-of-pay days.">
          <div className="grid gap-4 sm:grid-cols-2">
            {money('basic', 'Basic salary')}
            {money('hra', 'House rent allowance (HRA)')}
            {money('special_allowance', 'Special allowance')}
            {money('other_allowance', 'Other allowance')}
          </div>
        </Card>
        <Card title="Monthly deductions">
          <div className="space-y-4">
            <Toggle checked={v.pf_applicable} onChange={(c) => setV((s) => ({ ...s, pf_applicable: c }))} label="Provident fund (PF)"
              description="Deducts 12% of earned basic, capped at a basic of ₹15,000 (max ₹1,800/month)." />
            <div className="grid gap-4 sm:grid-cols-3">
              {money('professional_tax', 'Professional tax', 'e.g. 200')}
              {money('tds', 'Income tax (TDS)')}
              {money('other_deduction', 'Other deduction')}
            </div>
          </div>
        </Card>
      </div>
      <div>
        <Card title="Summary" className="lg:sticky lg:top-24">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Monthly gross</dt><dd className="font-medium tabular-nums">{fmtMoney(gross, currency)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Deductions</dt><dd className="font-medium text-rose-600 tabular-nums">− {fmtMoney(ded, currency)}</dd></div>
            <div className="flex justify-between border-t border-slate-100 pt-2 text-base"><dt className="font-semibold">Monthly net</dt><dd className="font-bold tabular-nums">{fmtMoney(gross - ded, currency)}</dd></div>
            <div className="flex justify-between pt-2"><dt className="text-slate-500">Annual gross (CTC*)</dt><dd className="font-medium tabular-nums">{fmtMoney(gross * 12, currency, { decimals: false })}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-slate-400">*Excludes employer PF contributions and bonuses.</p>
          {data.updated_at && <p className="mt-1 text-xs text-slate-400">Last updated {fmtDateTime(data.updated_at)}</p>}
          <Button type="submit" className="mt-5 w-full" loading={busy}>Save salary</Button>
        </Card>
      </div>
    </form>
  );
}

function LeaveTab({ id, today }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const bal = useApi(`/leaves/balances?year=${year}&employee_id=${id}`);
  const adj = useApi(`/admin/leave-adjustments?employee_id=${id}&year=${year}`);
  const history = useApi(`/admin/leaves?status=all&employee_id=${id}&year=${year}`);
  const types = useApi('/leave-types');
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ leave_type_id: '', days: '', reason: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/leave-adjustments', { employee_id: Number(id), year, leave_type_id: Number(v.leave_type_id), days: Number(v.days), reason: v.reason });
      toast.success('Balance adjusted');
      setOpen(false);
      bal.reload();
      adj.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (a) => {
    if (!(await confirm({ title: 'Remove adjustment?', message: `${a.days > 0 ? '+' : ''}${a.days} day(s) of ${a.leave_type} will be removed.`, danger: true, confirmLabel: 'Remove' }))) return;
    try {
      await api.del(`/admin/leave-adjustments/${a.id}`);
      bal.reload();
      adj.reload();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <div className="space-y-6">
      <Card title="Leave balance" actions={(
        <>
          <select className="input w-auto py-1.5" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
            {[year + 1, year, year - 1, year - 2].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => { setV({ leave_type_id: types.data?.find((t) => t.is_paid && t.active)?.id || '', days: '', reason: '' }); setError(''); setOpen(true); }}>Adjust balance</Button>
        </>
      )}>
        {bal.loading ? <PageLoader /> : <LeaveBalances balances={bal.data?.balances} />}
        {adj.data?.length > 0 && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Adjustments in {year}</p>
            <ul className="space-y-1.5">
              {adj.data.map((a) => (
                <li key={a.id} className="flex items-center gap-3 text-sm">
                  <Badge color={a.days > 0 ? 'green' : 'red'}>{a.days > 0 ? '+' : ''}{a.days}</Badge>
                  <span className="font-medium text-slate-700">{a.leave_type}</span>
                  <span className="flex-1 truncate text-slate-500">{a.reason}</span>
                  <IconButton icon={Trash2} label="Remove adjustment" variant="danger-ghost" onClick={() => remove(a)} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card title={`Leave history · ${year}`} padded={false}>
        {history.loading ? <PageLoader /> : !history.data?.length ? <EmptyState compact title="No leave in this year" /> : (
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {history.data.map((l) => (
                  <tr key={l.id}>
                    <td className="font-medium">{l.leave_type}</td>
                    <td className="whitespace-nowrap">{fmtDateRange(l.start_date, l.end_date)}</td>
                    <td className="whitespace-nowrap">{l.half_day ? 'Half day' : fmtDays(l.days)}</td>
                    <td className="max-w-xs truncate" title={l.reason}>{l.reason || '—'}</td>
                    <td><StatusBadge status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={`Adjust leave balance · ${year}`} size="sm"
        description="Use for carry-forward, comp-offs, prorating for mid-year joiners or corrections."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" form="adj-form" loading={busy}>Save</Button></>}>
        <form id="adj-form" onSubmit={save} className="space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Select label="Leave type" required value={v.leave_type_id} onChange={(e) => setV({ ...v, leave_type_id: e.target.value })}>
            {(types.data || []).filter((t) => t.is_paid).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          <Input label="Days" type="number" step="0.5" required value={v.days} onChange={(e) => setV({ ...v, days: e.target.value })}
            hint="Positive to add (e.g. 2), negative to deduct (e.g. -1.5)" />
          <Input label="Reason" required value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="e.g. Carry forward from last year" />
        </form>
      </Modal>
    </div>
  );
}

export default function EmployeeDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  const { settings, today, user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: e, setData, loading, error, reload } = useApi(`/employees/${id}`);
  const [pw, setPw] = useState(null);
  useDocumentTitle(e ? fullName(e) : 'Employee', settings?.company_name);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const isSelf = e.id === user.id;
  const resetPassword = async () => {
    if (!(await confirm({ title: 'Reset password?', message: `${fullName(e)} will be signed out everywhere and must sign in with a new temporary password.`, confirmLabel: 'Reset password' }))) return;
    try {
      const r = await api.post(`/employees/${id}/reset-password`);
      setPw(r.temporary_password);
    } catch (err) {
      toast.error(err);
    }
  };
  const toggleStatus = async () => {
    const deactivate = e.status === 'active';
    const ok = await confirm({
      title: deactivate ? `Deactivate ${e.first_name}?` : `Reactivate ${e.first_name}?`,
      message: deactivate
        ? <>They will be signed out and can no longer sign in. Their records are kept. {e.date_of_exit ? `Exit date stays ${fmtDate(e.date_of_exit)}.` : 'Exit date will be set to today.'} You can reactivate them any time.</>
        : 'They will be able to sign in again and their exit date will be cleared.',
      confirmLabel: deactivate ? 'Deactivate' : 'Reactivate', danger: deactivate,
    });
    if (!ok) return;
    try {
      const r = await api.put(`/employees/${id}`, { status: deactivate ? 'inactive' : 'active' });
      setData({ ...r, direct_reports: deactivate ? [] : e.direct_reports });
      toast.success(deactivate ? 'Employee deactivated' : 'Employee reactivated');
    } catch (err) {
      toast.error(err);
    }
  };
  const setTab = (t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });

  return (
    <div>
      <Link to="/admin/employees" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="size-4" /> All employees</Link>
      <div className="card mb-6 flex flex-wrap items-center gap-5 p-5">
        <Avatar person={e} size="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{fullName(e)}</h1>
            <StatusBadge status={e.status} />
            {e.role === 'admin' && <Badge color="violet">Administrator</Badge>}
            {e.must_change_password ? <Badge color="amber">Awaiting first sign-in</Badge> : null}
          </div>
          <p className="mt-0.5 text-sm text-slate-500">{[e.designation, e.department, e.emp_code].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            <a href={`mailto:${e.email}`} className="inline-flex items-center gap-1.5 hover:text-brand-600"><Mail className="size-3.5" />{e.email}</a>
            {e.phone && <a href={`tel:${e.phone}`} className="inline-flex items-center gap-1.5 hover:text-brand-600"><Phone className="size-3.5" />{e.phone}</a>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/admin/employees/${id}/edit`}><Button variant="secondary" icon={Pencil}>Edit</Button></Link>
          {!isSelf && <Button variant="secondary" icon={KeyRound} onClick={resetPassword}>Reset password</Button>}
          {!isSelf && e.role !== 'admin' && (
            e.status === 'active'
              ? <Button variant="danger-ghost" icon={UserX} onClick={toggleStatus}>Deactivate</Button>
              : <Button variant="success" icon={UserCheck} onClick={toggleStatus}>Reactivate</Button>
          )}
        </div>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'salary', label: 'Salary' }, { value: 'leave', label: 'Leave' }]} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Employment">
            <DefinitionList items={[
              ['Employee code', e.emp_code], ['Employment type', EMPLOYMENT_TYPES[e.employment_type]],
              ['Department', e.department], ['Designation', e.designation],
              ['Reporting manager', e.manager_id ? fullName({ first_name: e.manager_first_name, last_name: e.manager_last_name }) : 'Administrator (none set)'],
              ['Date of joining', fmtDate(e.date_of_joining)], ['Date of exit', e.date_of_exit ? fmtDate(e.date_of_exit) : ''],
              ['Last sign-in', e.last_login_at ? fmtDateTime(e.last_login_at) : 'Never'],
            ]} />
          </Card>
          <Card title="Personal">
            <DefinitionList items={[
              ['Date of birth', e.dob ? fmtDate(e.dob) : ''], ['Gender', e.gender ? e.gender[0].toUpperCase() + e.gender.slice(1) : ''],
              ['Blood group', e.blood_group], ['Phone', e.phone], ['Address', e.address],
              ['Emergency contact', [e.emergency_contact_name, e.emergency_contact_phone].filter(Boolean).join(' · ')],
            ]} />
          </Card>
          {e.direct_reports?.length > 0 && (
            <Card title={`Direct reports (${e.direct_reports.length})`} subtitle="This person approves their leave" className="lg:col-span-2">
              <div className="flex flex-wrap gap-2">
                {e.direct_reports.map((p) => (
                  <Link key={p.id} to={`/admin/employees/${p.id}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">
                    <Avatar person={p} size="sm" /><span className="font-medium text-slate-800">{fullName(p)}</span>
                    {p.designation && <span className="text-xs text-slate-500">{p.designation}</span>}
                  </Link>
                ))}
              </div>
            </Card>
          )}
          <Card title="Bank & statutory" className="lg:col-span-2">
            <DefinitionList cols={3} items={[['Bank', e.bank_name], ['Account number', e.bank_account], ['IFSC', e.bank_ifsc], ['PAN', e.pan], ['UAN', e.uan]]} />
          </Card>
        </div>
      )}
      {tab === 'salary' && <SalaryTab id={id} currency={settings?.currency} />}
      {tab === 'leave' && <LeaveTab id={id} today={today} />}

      <TempPasswordModal open={!!pw} email={e.email} password={pw} title="Password reset" onClose={() => { setPw(null); reload(); }} />
    </div>
  );
}
