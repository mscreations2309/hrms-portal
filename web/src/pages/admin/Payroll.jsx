import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RefreshCw, Send, Download, Pencil, Eye, Undo2, Trash2, BadgeIndianRupee, AlertTriangle } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { fmtMoney, fmtMonth, fmtNum, fmtDateTime, fullName } from '../../lib/format.js';
import {
  Alert, Avatar, Badge, Button, Card, EmptyState, ErrorState, IconButton, Input, Modal, MonthPicker, PageHeader, PageLoader, StatCard,
  StatusBadge, TableWrap, Textarea, useConfirm, useToast, cx,
} from '../../components/ui.jsx';

function EditPayslipModal({ slip, employee, onClose, onSaved, currency }) {
  const toast = useToast();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!slip) return;
    let o = {};
    try {
      o = JSON.parse(slip.overrides || '{}');
    } catch {
      o = {};
    }
    setV({
      lop_days: o.lop_days ?? '', bonus: slip.bonus || '', tds: o.tds ?? '', professional_tax: o.professional_tax ?? '',
      other_deduction: o.other_deduction ?? '', note: slip.note || '',
    });
    setError('');
  }, [slip]);
  if (!slip || !v) return null;
  const b = (k) => ({ value: v[k], onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { note: v.note, bonus: v.bonus === '' ? 0 : Number(v.bonus) };
      for (const k of ['lop_days', 'tds', 'professional_tax', 'other_deduction']) body[k] = v[k] === '' ? null : Number(v[k]);
      await api.put(`/admin/payslips/${slip.id}`, body);
      toast.success('Payslip updated');
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Adjust payslip · ${fullName(employee)}`} description={`${fmtMonth(slip.month)} · leave a field blank to use the automatic value`} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="slip-form" loading={busy}>Save &amp; recalculate</Button></>}>
      <form id="slip-form" onSubmit={save} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Loss-of-pay days" type="number" step="0.5" min="0" max={slip.days_in_month} placeholder={slip.lop_override ? '' : `Auto: ${fmtNum(slip.lop_days)}`}
            hint={slip.lop_override ? 'Manually overridden — clear to use attendance/leave data' : 'Calculated from unpaid leave, absences & joining/exit dates'} {...b('lop_days')} />
          <Input label="Bonus / incentive" type="number" min="0" step="0.01" placeholder="0" {...b('bonus')} />
          <Input label="Income tax (TDS)" type="number" min="0" step="0.01" placeholder="From salary structure" {...b('tds')} />
          <Input label="Professional tax" type="number" min="0" step="0.01" placeholder="From salary structure" {...b('professional_tax')} />
          <Input label="Other deduction" type="number" min="0" step="0.01" placeholder="From salary structure" {...b('other_deduction')} />
        </div>
        <Textarea label="Note on payslip" rows={2} maxLength={500} placeholder="Visible to the employee, e.g. 'Includes Diwali bonus'" {...b('note')} />
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          Current: gross {fmtMoney(slip.gross, currency)} · deductions {fmtMoney(slip.total_deductions, currency)} · net <strong>{fmtMoney(slip.net_pay, currency)}</strong>
        </div>
      </form>
    </Modal>
  );
}

export default function Payroll() {
  const { settings, today } = useAuth();
  useDocumentTitle('Payroll', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') || today.slice(0, 7);
  const setMonth = (m) => setParams({ month: m }, { replace: true });
  const { data, loading, error, reload } = useApi(`/admin/payroll?month=${month}`);
  const [busy, setBusy] = useState('');
  const [edit, setEdit] = useState(null);
  const cur = settings?.currency;
  const isCurrent = month === today.slice(0, 7);

  const run = async (key, fn, success) => {
    setBusy(key);
    try {
      const r = await fn();
      if (success) toast.success(typeof success === 'function' ? success(r) : success);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };

  const generate = () => run('gen', () => api.post('/admin/payroll/generate', { month }),
    (r) => `${r.generated} draft payslip${r.generated === 1 ? '' : 's'} calculated${r.skipped ? ` · ${r.skipped} already published` : ''}${r.no_salary ? ` · ${r.no_salary} skipped (no salary set)` : ''}`);
  const publishAll = async () => {
    const n = data.counts.draft;
    const ok = await confirm({
      title: `Publish ${n} payslip${n === 1 ? '' : 's'}?`,
      message: <>Employees will be able to see their {fmtMonth(month)} payslips. Figures are recalculated one last time using the latest attendance and leave data, and included expense claims are marked as paid.</>,
      confirmLabel: 'Publish all',
    });
    if (ok) run('pub', () => api.post('/admin/payroll/publish', { month }), (r) => `${r.published} payslip(s) published`);
  };
  const act = async (slip, action, emp) => {
    if (action === 'delete') {
      if (!(await confirm({ title: 'Delete draft?', message: `The draft payslip for ${fullName(emp)} will be removed.`, danger: true, confirmLabel: 'Delete' }))) return;
      return run(`${slip.id}`, () => api.del(`/admin/payslips/${slip.id}`), 'Draft deleted');
    }
    if (action === 'unpublish') {
      if (!(await confirm({ title: 'Unpublish payslip?', message: `${fullName(emp)} will no longer see this payslip until it is published again. Reimbursements on it return to "approved".`, confirmLabel: 'Unpublish' }))) return;
      return run(`${slip.id}`, () => api.post(`/admin/payslips/${slip.id}/unpublish`), 'Payslip moved back to draft');
    }
    if (action === 'publish') return run(`${slip.id}`, () => api.post(`/admin/payslips/${slip.id}/publish`), `Published for ${emp.first_name}`);
    return undefined;
  };

  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  const missingSalary = rows.filter((r) => !r.monthly_gross && !r.out_of_range && !r.payslip);
  const notGenerated = rows.filter((r) => !r.payslip && r.monthly_gross).length;

  return (
    <div>
      <PageHeader title="Payroll" subtitle="Calculate, review and publish monthly payslips."
        actions={(
          <>
            <MonthPicker value={month} onChange={setMonth} max={today.slice(0, 7)} />
            <Button variant="secondary" icon={Download} disabled={!data || !(data.counts.draft + data.counts.published)}
              onClick={() => download(`/admin/reports/payroll.csv?month=${month}`, `payroll-${month}.csv`).catch(toast.error)}>Export</Button>
          </>
        )} />

      {loading || !data ? <PageLoader /> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Gross pay" value={fmtMoney(data.totals.gross, cur, { decimals: false })} icon={BadgeIndianRupee} />
            <StatCard label="Deductions" value={fmtMoney(data.totals.deductions, cur, { decimals: false })} tone="rose" />
            <StatCard label="Reimbursements" value={fmtMoney(data.totals.reimbursement, cur, { decimals: false })} tone="violet" />
            <StatCard label="Net payout" value={fmtMoney(data.totals.net, cur, { decimals: false })} tone="green" hint={`${data.counts.published} published · ${data.counts.draft} draft`} />
          </div>

          <Card className="mb-6">
            <ol className="grid gap-4 md:grid-cols-3">
              {[
                ['1', 'Calculate drafts', 'Uses salary structures, unpaid leave, absences and approved expense claims.',
                  <Button key="g" variant={data.counts.draft || data.counts.published ? 'secondary' : 'primary'} icon={RefreshCw} loading={busy === 'gen'} onClick={generate}
                    disabled={!rows.length}>{data.counts.draft || data.counts.published ? 'Recalculate drafts' : 'Calculate payroll'}</Button>],
                ['2', 'Review & adjust', 'Add bonuses, override LOP days or tax for individual employees using the edit button.', null],
                ['3', 'Publish', 'Employees can view and download their payslips once published.',
                  <Button key="p" icon={Send} loading={busy === 'pub'} onClick={publishAll} disabled={!data.counts.draft}>Publish {data.counts.draft || ''} draft{data.counts.draft === 1 ? '' : 's'}</Button>],
              ].map(([n, t, d, btn]) => (
                <li key={n} className="flex gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{n}</span>
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800">{t}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{d}</p>
                    {btn && <div className="mt-3">{btn}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          {isCurrent && <Alert type="warning" className="mb-4">{fmtMonth(month)} is still in progress. Drafts reflect data up to today — recalculate at month end before publishing.</Alert>}
          {missingSalary.length > 0 && (
            <Alert type="warning" title="Salary not set" className="mb-4">
              {missingSalary.map((r, i) => (
                <span key={r.employee.id}>{i > 0 && ', '}<Link className="font-medium underline" to={`/admin/employees/${r.employee.id}?tab=salary`}>{fullName(r.employee)}</Link></span>
              ))} {missingSalary.length === 1 ? 'has' : 'have'} no salary structure and will be skipped. Set a salary if they should be paid through payroll.
            </Alert>
          )}
          {notGenerated > 0 && (data.counts.draft + data.counts.published) > 0 && (
            <Alert type="info" className="mb-4">{notGenerated} employee(s) have no payslip for this month yet. Click “Recalculate drafts” to include them.</Alert>
          )}

          <Card padded={false}>
            {!rows.length ? (
              <EmptyState icon={BadgeIndianRupee} title="No employees in this month" description="Only employees employed during the selected month appear here." />
            ) : (
              <TableWrap>
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Employee</th><th className="text-right">Paid days</th><th className="text-right">LOP</th><th className="text-right">Gross</th>
                      <th className="text-right">Deductions</th><th className="text-right">Reimb.</th><th className="text-right">Net pay</th><th>Status</th><th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map(({ employee: e, payslip: p, monthly_gross: mg }) => (
                      <tr key={e.id} className={cx(!p && 'text-slate-400')}>
                        <td>
                          <div className="flex items-center gap-3">
                            <Avatar person={e} size="sm" />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800">{fullName(e)}</p>
                              <p className="text-xs text-slate-500">{e.emp_code} · {mg ? `${fmtMoney(mg, cur, { decimals: false })}/mo` : <span className="text-amber-600">no salary</span>}</p>
                            </div>
                          </div>
                        </td>
                        {p ? (
                          <>
                            <td className="text-right tabular-nums">{fmtNum(p.paid_days)}/{p.days_in_month}</td>
                            <td className="text-right tabular-nums">
                              <span className={cx(p.lop_days > 0 && 'font-medium text-rose-600')}>{fmtNum(p.lop_days)}</span>
                              {p.lop_override ? <Badge className="ml-1" color="amber">manual</Badge> : null}
                            </td>
                            <td className="text-right tabular-nums">{fmtMoney(p.gross, cur)}{p.bonus > 0 && <p className="text-[11px] text-emerald-600">incl. bonus {fmtMoney(p.bonus, cur, { decimals: false })}</p>}</td>
                            <td className="text-right tabular-nums">{fmtMoney(p.total_deductions, cur)}</td>
                            <td className="text-right tabular-nums">{p.reimbursement ? fmtMoney(p.reimbursement, cur) : '—'}</td>
                            <td className="text-right font-semibold text-slate-900 tabular-nums">{fmtMoney(p.net_pay, cur)}</td>
                            <td><StatusBadge status={p.status} />{p.published_at && <p className="mt-0.5 text-[11px] text-slate-400">{fmtDateTime(p.published_at)}</p>}</td>
                            <td className="text-right whitespace-nowrap">
                              <div className="flex justify-end gap-0.5">
                                <Link to={`/payslips/${p.id}`}><IconButton icon={Eye} label="View payslip" /></Link>
                                {p.status === 'draft' ? (
                                  <>
                                    <IconButton icon={Pencil} label="Adjust" onClick={() => setEdit({ slip: p, employee: e })} />
                                    <IconButton icon={Send} label="Publish" disabled={busy === `${p.id}`} onClick={() => act(p, 'publish', e)} />
                                    <IconButton icon={Trash2} label="Delete draft" variant="danger-ghost" onClick={() => act(p, 'delete', e)} />
                                  </>
                                ) : (
                                  <IconButton icon={Undo2} label="Unpublish" onClick={() => act(p, 'unpublish', e)} />
                                )}
                              </div>
                            </td>
                          </>
                        ) : (
                          <td colSpan={8} className="text-sm italic">{mg ? 'Not calculated yet' : 'No salary set — not included in payroll'}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  {(data.counts.draft + data.counts.published) > 0 && (
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td className="px-4 py-3">Total</td><td /><td />
                        <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(data.totals.gross, cur)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(data.totals.deductions, cur)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(data.totals.reimbursement, cur)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(data.totals.net, cur)}</td>
                        <td /><td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </TableWrap>
            )}
          </Card>
          <p className="mt-4 flex items-start gap-1.5 text-xs text-slate-500">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Salary is prorated as (monthly amount × paid days ÷ days in month). PF is 12% of earned basic capped at ₹15,000 basic. Tax figures come from each employee's salary structure — verify statutory amounts with your accountant.
          </p>
        </>
      )}
      <EditPayslipModal slip={edit?.slip} employee={edit?.employee} currency={cur} onClose={() => setEdit(null)} onSaved={reload} />
    </div>
  );
}
