import { useEffect, useState } from 'react';
import { Check, X, Plus, ClipboardCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { LEAVE_COLORS, fmtDate, fmtDateRange, fmtDateTime, fmtDays, fmtNum, fullName } from '../../lib/format.js';
import {
  Avatar, Button, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, StatusBadge, TableWrap, Tabs, Textarea, useConfirm, useToast, cx,
} from '../../components/ui.jsx';
import ApplyLeaveModal from '../../components/ApplyLeaveModal.jsx';
import { refreshCounts } from '../../components/Layout.jsx';
import { TeamCalendar } from '../MyLeave.jsx';

export function ReviewModal({ leave, onClose, onDone, base = '/admin/leaves' }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [balance, setBalance] = useState(null);
  useEffect(() => {
    setNote('');
    setBalance(null);
    if (leave) {
      api.get(`/leaves/balances?year=${leave.start_date.slice(0, 4)}&employee_id=${leave.employee_id}`)
        .then((r) => setBalance(r.balances.find((b) => b.leave_type_id === leave.leave_type_id)))
        .catch(() => {});
    }
  }, [leave]);
  if (!leave) return null;
  const act = async (action) => {
    setBusy(action);
    try {
      await api.post(`${base}/${leave.id}/${action}`, { review_note: note });
      toast.success(action === 'approve' ? 'Leave approved' : 'Leave rejected');
      refreshCounts();
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal open onClose={onClose} title="Review leave request"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button variant="danger" icon={X} loading={busy === 'reject'} disabled={!!busy} onClick={() => act('reject')}>Reject</Button>
          <Button variant="success" icon={Check} loading={busy === 'approve'} disabled={!!busy} onClick={() => act('approve')} className="primary-action">Approve</Button>
        </>
      )}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Avatar person={leave} />
          <div>
            <p className="font-semibold text-slate-900">{fullName(leave)}</p>
            <p className="text-xs text-slate-500">{leave.emp_code} · applied {fmtDateTime(leave.created_at)}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
          <div><p className="text-xs text-slate-500">Leave type</p><p className="font-medium">{leave.leave_type}</p></div>
          <div><p className="text-xs text-slate-500">Duration</p><p className="font-medium">{leave.half_day ? 'Half day' : fmtDays(leave.days)}</p></div>
          <div className="col-span-2"><p className="text-xs text-slate-500">Dates</p><p className="font-medium">{fmtDate(leave.start_date, { weekday: true })}{leave.end_date !== leave.start_date ? ` → ${fmtDate(leave.end_date, { weekday: true })}` : ''}</p></div>
          {balance && balance.is_paid && (
            <div className="col-span-2"><p className="text-xs text-slate-500">{leave.leave_code} balance ({leave.start_date.slice(0, 4)})</p>
              <p className="font-medium">{fmtNum(balance.entitled)} entitled · {fmtNum(balance.used)} used · {fmtNum(balance.pending)} pending (incl. this) · <span className="text-emerald-700">{fmtNum(balance.available)} left after approval</span></p>
            </div>
          )}
        </div>
        {leave.reason && <div><p className="text-xs font-medium text-slate-500">Reason</p><p className="mt-1 text-sm whitespace-pre-line text-slate-700">{leave.reason}</p></div>}
        <Textarea label="Note to employee (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </div>
    </Modal>
  );
}

export default function AdminLeaves() {
  const { settings, today } = useAuth();
  useDocumentTitle('Leave Requests', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState('pending');
  const [review, setReview] = useState(null);
  const [record, setRecord] = useState(false);
  const { data, loading, error, reload } = useApi(status === 'calendar' ? null : `/admin/leaves?status=${status}`);
  const pending = useApi('/admin/leaves?status=pending');
  const emps = useApi('/employees?status=active');
  const types = useApi('/leave-types');

  const reloadAll = () => {
    reload();
    pending.reload();
  };
  const quick = async (l, action) => {
    try {
      await api.post(`/admin/leaves/${l.id}/${action}`, {});
      toast.success(action === 'approve' ? `Approved ${l.first_name}'s leave` : `Rejected ${l.first_name}'s leave`);
      refreshCounts();
      reloadAll();
    } catch (e) {
      toast.error(e);
    }
  };
  const cancel = async (l) => {
    const ok = await confirm({
      title: 'Revoke approved leave?',
      message: `${fullName(l)}'s ${l.leave_type} for ${fmtDateRange(l.start_date, l.end_date)} will be cancelled and the days returned to their balance.`,
      confirmLabel: 'Revoke leave', danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/leaves/${l.id}/cancel`);
      toast.success('Leave cancelled');
      reloadAll();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div>
      <PageHeader title="Leave Requests" subtitle="Approve or reject time off, and record leave on behalf of employees."
        actions={<Button icon={Plus} onClick={() => setRecord(true)}>Record leave</Button>} />
      <Tabs value={status} onChange={setStatus} tabs={[
        { value: 'pending', label: 'Pending', count: pending.data?.length },
        { value: 'approved', label: 'Approved' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'cancelled', label: 'Cancelled' },
        { value: 'all', label: 'All' },
        { value: 'calendar', label: 'Calendar' },
      ]} />
      {status === 'calendar' ? <TeamCalendar today={today} /> : (
        <Card padded={false}>
          {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.length ? (
            <EmptyState icon={ClipboardCheck} title={status === 'pending' ? 'All caught up!' : 'Nothing here'}
              description={status === 'pending' ? 'There are no leave requests waiting for your approval.' : undefined} />
          ) : (
            <TableWrap>
              <table className="table-base">
                <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Avatar person={l} size="sm" />
                          <div><p className="font-medium text-slate-800">{fullName(l)}</p><p className="text-xs text-slate-500">{fmtDate(l.created_at.slice(0, 10))}</p></div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className={cx('mr-2 inline-block size-2 rounded-full', (LEAVE_COLORS[l.color] || LEAVE_COLORS.blue).bg)} />{l.leave_type}
                      </td>
                      <td className="whitespace-nowrap">{fmtDateRange(l.start_date, l.end_date)}</td>
                      <td className="whitespace-nowrap">{l.half_day ? 'Half day' : fmtDays(l.days)}</td>
                      <td className="max-w-[14rem]">
                        <p className="truncate" title={l.reason}>{l.reason || <span className="text-slate-400">—</span>}</p>
                        {l.review_note && <p className="truncate text-xs text-slate-500" title={l.review_note}>Note: {l.review_note}</p>}
                      </td>
                      <td><StatusBadge status={l.status} /></td>
                      <td className="text-right whitespace-nowrap">
                        {l.status === 'pending' && (
                          <div className="flex justify-end gap-1">
                            <Button size="xs" variant="ghost" onClick={() => setReview(l)}>Review</Button>
                            <Button size="xs" variant="success" icon={Check} onClick={() => quick(l, 'approve')} aria-label={`Approve ${fullName(l)}`}>Approve</Button>
                            <Button size="xs" variant="danger-ghost" icon={X} onClick={() => setReview(l)} aria-label={`Reject ${fullName(l)}`}>Reject</Button>
                          </div>
                        )}
                        {l.status === 'approved' && <Button size="xs" variant="danger-ghost" onClick={() => cancel(l)}>Revoke</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      )}
      <ReviewModal leave={review} onClose={() => setReview(null)} onDone={reloadAll} />
      {record && <ApplyLeaveModal onClose={() => setRecord(false)} onSaved={reloadAll} types={types.data} today={today} employees={emps.data || []} />}
    </div>
  );
}
