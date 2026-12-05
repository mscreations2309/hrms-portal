import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Pencil, Home } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { addDays, dow, fmtDate, fmtDuration, fmtNum, fmtTime, fullName, WEEKDAYS } from '../../lib/format.js';
import {
  Alert, Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, Modal, MonthPicker, PageHeader, PageLoader, Select, TableWrap, Tabs,
  Textarea, useConfirm, useToast, cx,
} from '../../components/ui.jsx';
import { CODES, Legend } from '../../components/attendanceCodes.jsx';

function EditAttendanceModal({ target, onClose, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (target) {
      const a = target.attendance;
      setV({
        status: a?.status || 'present', check_in: a?.check_in || '', check_out: a?.check_out || '',
        work_mode: a?.work_mode || 'office', note: a?.note || '',
      });
      setError('');
    }
  }, [target]);
  if (!target || !v) return null;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.put('/admin/attendance', { employee_id: target.employee.id, date: target.date, ...v, check_in: v.check_in || null, check_out: v.check_out || null });
      toast.success('Attendance saved');
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Clear attendance record?', message: 'The day will show as not marked.', danger: true, confirmLabel: 'Clear' }))) return;
    try {
      await api.del(`/admin/attendance/${target.attendance.id}`);
      toast.success('Attendance record cleared');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    }
  };
  return (
    <Modal open onClose={onClose} title={`${fullName(target.employee)} · ${fmtDate(target.date, { weekday: true })}`}
      description={target.leave ? 'Note: this employee has approved leave on this day.' : target.holiday ? `Holiday: ${target.holiday}` : undefined}
      footer={(
        <>
          {target.attendance && <Button variant="danger-ghost" className="mr-auto" onClick={remove}>Clear record</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="att-form" loading={busy}>Save</Button>
        </>
      )}>
      <form id="att-form" onSubmit={save} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Status">
          {[['present', 'Present'], ['half_day', 'Half day'], ['absent', 'Absent']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={v.status === k} onClick={() => setV({ ...v, status: k })}
              className={cx('rounded-lg border px-3 py-2 text-sm font-medium transition', v.status === k ? 'border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
              {l}
            </button>
          ))}
        </div>
        {v.status !== 'absent' && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Input label="Check in" type="time" value={v.check_in} onChange={(e) => setV({ ...v, check_in: e.target.value })} />
              <Input label="Check out" type="time" value={v.check_out} onChange={(e) => setV({ ...v, check_out: e.target.value })} />
            </div>
            <Select label="Work mode" value={v.work_mode} onChange={(e) => setV({ ...v, work_mode: e.target.value })}>
              <option value="office">Office</option><option value="wfh">Work from home</option>
            </Select>
          </>
        )}
        <Textarea label="Note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="Reason for correction (optional)" />
        {v.status === 'absent' && <p className="text-xs text-slate-500">An absent day counts as loss of pay in payroll.</p>}
        {v.status === 'half_day' && <p className="text-xs text-slate-500">A half day on a working day counts as 0.5 day loss of pay unless half-day leave is applied.</p>}
      </form>
    </Modal>
  );
}

export function DailyView({ today, base = '/admin/attendance', readOnly = false }) {
  const [date, setDate] = useState(today);
  const { data, loading, error, reload } = useApi(`${base}/day?date=${date}`);
  const [edit, setEdit] = useState(null);
  const rows = data?.rows || [];
  const count = (f) => rows.filter(f).length;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white shadow-sm">
          <button type="button" className="rounded-l-lg p-2 text-slate-500 hover:bg-slate-50" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft className="size-4" /></button>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="border-0 bg-transparent px-1 py-1.5 text-sm font-medium text-slate-700 focus:ring-0 focus:outline-none" aria-label="Date" />
          <button type="button" className="rounded-r-lg p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-30" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><ChevronRight className="size-4" /></button>
        </div>
        {date !== today && <Button variant="ghost" size="sm" onClick={() => setDate(today)}>Today</Button>}
        <span className="text-sm text-slate-500">{WEEKDAYS[dow(date)]}</span>
        {data && (
          <div className="ml-auto flex flex-wrap gap-2 text-xs">
            <Badge color="green">{count((r) => ['P', 'HD'].includes(r.code))} present</Badge>
            <Badge color="blue">{count((r) => ['L', 'LH', 'U', 'UH'].includes(r.code))} on leave</Badge>
            <Badge color="amber">{count((r) => ['M', 'T'].includes(r.code))} not marked</Badge>
          </div>
        )}
      </div>
      <Card padded={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !rows.length ? <EmptyState title="No employees on this date" /> : (
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>Employee</th><th>Status</th><th>Check in</th><th>Check out</th><th>Hours</th><th>Note</th>{!readOnly && <th />}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const c = CODES[r.code];
                  const a = r.attendance;
                  return (
                    <tr key={r.employee.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Avatar person={r.employee} size="sm" />
                          <div><p className="font-medium text-slate-800">{fullName(r.employee)}</p><p className="text-xs text-slate-500">{r.employee.emp_code}</p></div>
                        </div>
                      </td>
                      <td>
                        <span className={cx('inline-block rounded px-1.5 py-0.5 text-xs font-semibold', c.cls)}>{r.code === 'T' ? 'Not checked in' : c.label}</span>
                        {a?.work_mode === 'wfh' && a.status !== 'absent' && <Badge color="cyan" className="ml-1.5"><Home className="size-3" />WFH</Badge>}
                        {r.holiday && <p className="mt-0.5 text-xs text-violet-600">{r.holiday}</p>}
                      </td>
                      <td className="whitespace-nowrap">{fmtTime(a?.check_in)}</td>
                      <td className="whitespace-nowrap">{a?.check_in && !a.check_out && date === today ? <span className="text-emerald-600">Working…</span> : fmtTime(a?.check_out)}</td>
                      <td className="whitespace-nowrap">{a?.minutes != null ? fmtDuration(a.minutes) : '—'}</td>
                      <td className="max-w-[12rem] truncate text-slate-500" title={a?.note}>{a?.note || ''}{a?.edited_by_admin ? <Badge className="ml-1">edited</Badge> : null}</td>
                      {!readOnly && <td className="text-right"><Button size="xs" variant="ghost" icon={Pencil} onClick={() => setEdit({ ...r, date })}>Edit</Button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <EditAttendanceModal target={edit} onClose={() => setEdit(null)} onSaved={reload} />
    </>
  );
}

export function RegisterView({ today, base = '/admin/attendance', readOnly = false }) {
  const toast = useToast();
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data, loading, error, reload } = useApi(`${base}/register?month=${month}`);
  const [edit, setEdit] = useState(null);

  const openCell = async (row, d) => {
    const code = row.days[d].code;
    if (readOnly || code === 'F' || code === 'N') return;
    try {
      const day = await api.get(`/admin/attendance/day?date=${d}`);
      const r = day.rows.find((x) => x.employee.id === row.employee.id);
      if (r) setEdit({ ...r, date: d });
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <MonthPicker value={month} onChange={setMonth} max={today.slice(0, 7)} />
        {!readOnly && <Button variant="secondary" size="sm" icon={Download} className="ml-auto"
          onClick={() => download(`/admin/reports/attendance.csv?month=${month}`, `attendance-${month}.csv`).catch(toast.error)}>Export CSV</Button>}
      </div>
      <Card padded={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.rows.length ? <EmptyState title="No employees in this month" /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 border-b border-slate-200 bg-slate-50 px-4 py-2 text-left font-semibold text-slate-600">Employee</th>
                  {data.dates.map((d) => (
                    <th key={d} className={cx('border-b border-slate-200 px-0.5 py-1.5 text-center font-medium', d === today ? 'bg-brand-50 text-brand-700' : 'bg-slate-50 text-slate-500')}>
                      <div>{Number(d.slice(8))}</div><div className="text-[9px] font-normal">{WEEKDAYS[dow(d)][0]}</div>
                    </th>
                  ))}
                  {['P', 'L', 'LOP'].map((h) => <th key={h} className="border-b border-slate-200 bg-slate-50 px-2 py-2 text-center font-semibold text-slate-600">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.employee.id} className="group">
                    <td className="sticky left-0 z-10 border-b border-slate-100 bg-white px-4 py-1.5 font-medium whitespace-nowrap text-slate-800 group-hover:bg-slate-50">{fullName(row.employee)}</td>
                    {data.dates.map((d) => {
                      const cell = row.days[d];
                      const c = CODES[cell.code];
                      const clickable = !readOnly && !['F', 'N'].includes(cell.code);
                      return (
                        <td key={d} className="border-b border-slate-100 p-0.5 text-center">
                          <button type="button" disabled={!clickable} onClick={() => openCell(row, d)} title={`${fmtDate(d)} — ${c.label}${cell.wfh ? ' (WFH)' : ''}`}
                            className={cx('relative h-7 w-7 rounded text-[10px] font-bold transition', c.cls, clickable && 'hover:ring-2 hover:ring-brand-400', !clickable && 'cursor-default')}>
                            {c.short}
                            {cell.wfh && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-cyan-500" />}
                          </button>
                        </td>
                      );
                    })}
                    <td className="border-b border-slate-100 px-2 text-center font-semibold text-emerald-700">{fmtNum(row.summary.present + row.summary.half_day * 0.5)}</td>
                    <td className="border-b border-slate-100 px-2 text-center font-semibold text-blue-700">{fmtNum(row.summary.leave + row.summary.unpaid_leave)}</td>
                    <td className={cx('border-b border-slate-100 px-2 text-center font-semibold', row.summary.lop ? 'text-rose-600' : 'text-slate-400')}>{fmtNum(row.summary.lop)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="mt-4 space-y-2">
        <Legend codes={['P', 'HD', 'L', 'LH', 'U', 'A', 'H', 'W', 'M']} />
        <p className="text-xs text-slate-500"><span className="mr-1 inline-block size-1.5 rounded-full bg-cyan-500 align-middle" /> dot = worked from home.{readOnly ? '' : ' Click any day to correct it.'} LOP = loss-of-pay days used by payroll.</p>
      </div>
      <EditAttendanceModal target={edit} onClose={() => setEdit(null)} onSaved={reload} />
    </>
  );
}

export default function AdminAttendance() {
  const { settings, today } = useAuth();
  useDocumentTitle('Attendance', settings?.company_name);
  const [tab, setTab] = useState('daily');
  return (
    <div>
      <PageHeader title="Attendance" subtitle="Review check-ins, fix missed punches and see the monthly register." />
      <Alert type="info" className="mb-5">
        {settings?.lop_on_missing_attendance === 'true'
          ? 'Days without attendance are treated as loss of pay in payroll.'
          : 'Days without attendance ("Not marked") are not deducted from salary. Mark them Absent to apply loss of pay. You can change this in Settings.'}
      </Alert>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'daily', label: 'Daily view' }, { value: 'register', label: 'Monthly register' }]} />
      {tab === 'daily' ? <DailyView today={today} /> : <RegisterView today={today} />}
    </div>
  );
}
