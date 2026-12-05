import { useState } from 'react';
import { Plus, Plane, CalendarRange } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { LEAVE_COLORS, fmtDate, fmtDateRange, fmtDays, fmtDateTime, fullName } from '../lib/format.js';
import {
  Button, Card, EmptyState, ErrorState, MonthPicker, PageHeader, PageLoader, StatusBadge, TableWrap, Tabs, useConfirm, useToast, cx,
} from '../components/ui.jsx';
import LeaveBalances from '../components/LeaveBalances.jsx';
import ApplyLeaveModal from '../components/ApplyLeaveModal.jsx';
import MonthCalendar from '../components/MonthCalendar.jsx';

export function TeamCalendar({ today }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data } = useApi(`/leaves/calendar?month=${month}`);
  const { data: holidays } = useApi(`/holidays?year=${month.slice(0, 4)}`);
  const leaves = data?.leaves || [];
  return (
    <Card title="Team leave calendar" subtitle="Approved leave across the team" actions={<MonthPicker value={month} onChange={setMonth} />}>
      <MonthCalendar
        month={month}
        today={today}
        dayClass={(d) => (holidays?.some((h) => h.date === d && !h.optional) ? 'bg-violet-50/60' : '')}
        renderDay={(d) => {
          const hol = holidays?.find((h) => h.date === d);
          const items = leaves.filter((l) => l.start_date <= d && l.end_date >= d);
          return (
            <div className="space-y-0.5">
              {hol && <p className="truncate rounded bg-violet-100 px-1 text-[10px] font-medium text-violet-700" title={hol.name}>{hol.name}</p>}
              {items.slice(0, 3).map((l) => (
                <p key={l.id} title={`${fullName(l)} — ${l.leave_type}`} className={cx('truncate rounded px-1 text-[10px] font-medium', (LEAVE_COLORS[l.color] || LEAVE_COLORS.blue).soft)}>
                  {l.first_name}{l.half_day ? ' (½)' : ''}
                </p>
              ))}
              {items.length > 3 && <p className="text-[10px] text-slate-500">+{items.length - 3} more</p>}
            </div>
          );
        }}
      />
    </Card>
  );
}

export default function MyLeave() {
  const { settings, today } = useAuth();
  useDocumentTitle('My Leave', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [tab, setTab] = useState('requests');
  const [open, setOpen] = useState(false);
  const bal = useApi(`/leaves/balances?year=${year}`);
  const reqs = useApi('/leaves/my');
  const types = useApi('/leave-types');

  const reloadAll = () => {
    bal.reload();
    reqs.reload();
  };

  const cancel = async (l) => {
    const ok = await confirm({
      title: 'Cancel leave request?',
      message: `Your ${l.leave_type} for ${fmtDateRange(l.start_date, l.end_date)} will be cancelled${l.status === 'approved' ? ' and the days returned to your balance' : ''}.`,
      confirmLabel: 'Cancel request', cancelLabel: 'Keep it', danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/leaves/${l.id}/cancel`);
      toast.success('Leave request cancelled');
      reloadAll();
    } catch (e) {
      toast.error(e);
    }
  };

  if (reqs.error) return <ErrorState error={reqs.error} onRetry={reqs.reload} />;

  const years = [...new Set([Number(today.slice(0, 4)) + 1, Number(today.slice(0, 4)), ...(reqs.data || []).map((r) => Number(r.start_date.slice(0, 4)))])].sort((a, b) => b - a);

  return (
    <div>
      <PageHeader title="My Leave" subtitle="Check balances, apply for time off and track your requests."
        actions={<Button icon={Plus} onClick={() => setOpen(true)}>Apply for leave</Button>} />

      <Card title="Leave balance" className="mb-6" actions={(
        <select className="input w-auto py-1.5" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      )}>
        {bal.loading ? <PageLoader /> : <LeaveBalances balances={bal.data?.balances} />}
      </Card>

      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'requests', label: 'My requests' }, { value: 'calendar', label: 'Team calendar' }]} />

      {tab === 'requests' && (
        <Card padded={false}>
          {reqs.loading ? <PageLoader /> : !reqs.data?.length ? (
            <EmptyState icon={Plane} title="No leave requests yet" description="When you apply for leave, it will appear here with its status."
              action={<Button icon={Plus} onClick={() => setOpen(true)}>Apply for leave</Button>} />
          ) : (
            <TableWrap>
              <table className="table-base">
                <thead>
                  <tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th>Applied</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reqs.data.map((l) => {
                    const canCancel = l.status === 'pending' || (l.status === 'approved' && l.start_date > today);
                    return (
                      <tr key={l.id}>
                        <td>
                          <span className={cx('inline-block size-2 rounded-full align-middle', (LEAVE_COLORS[l.color] || LEAVE_COLORS.blue).bg)} />
                          <span className="ml-2 font-medium text-slate-800">{l.leave_type}</span>
                        </td>
                        <td className="whitespace-nowrap">{fmtDateRange(l.start_date, l.end_date)}</td>
                        <td className="whitespace-nowrap">{l.half_day ? 'Half day' : fmtDays(l.days)}</td>
                        <td className="max-w-xs">
                          <p className="truncate" title={l.reason}>{l.reason || <span className="text-slate-400">—</span>}</p>
                          {l.review_note && <p className="truncate text-xs text-slate-500" title={l.review_note}>Note: {l.review_note}</p>}
                        </td>
                        <td>
                          <StatusBadge status={l.status} />
                          {l.reviewer_first_name && ['approved', 'rejected'].includes(l.status) && <p className="mt-0.5 text-xs text-slate-500">by {fullName({ first_name: l.reviewer_first_name, last_name: l.reviewer_last_name })}</p>}
                        </td>
                        <td className="whitespace-nowrap text-slate-500" title={fmtDateTime(l.created_at)}>{fmtDate(l.created_at.slice(0, 10))}</td>
                        <td className="text-right">
                          {canCancel && <Button size="xs" variant="danger-ghost" onClick={() => cancel(l)}>Cancel</Button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      )}
      {tab === 'calendar' && <TeamCalendar today={today} />}

      {open && <ApplyLeaveModal onClose={() => setOpen(false)} onSaved={reloadAll} balances={bal.data?.balances}
        types={types.data} today={today} />}
      <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-400"><CalendarRange className="size-3.5" /> Weekends and company holidays are not counted as leave days.</p>
    </div>
  );
}
