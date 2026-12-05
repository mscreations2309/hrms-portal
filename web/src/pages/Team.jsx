import { useState } from 'react';
import { Check, X, ClipboardCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { LEAVE_COLORS, fmtDate, fmtDateRange, fmtDays, fullName } from '../lib/format.js';
import {
  Avatar, Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, StatusBadge, TableWrap, Tabs, useToast, cx,
} from '../components/ui.jsx';
import { refreshCounts } from '../components/Layout.jsx';
import { ReviewModal } from './admin/Leaves.jsx';
import { DailyView, RegisterView } from './admin/Attendance.jsx';

function TeamLeaves() {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [review, setReview] = useState(null);
  const { data, loading, error, reload } = useApi(`/team/leaves?status=${status}`);
  const pending = useApi('/team/leaves?status=pending');
  const reloadAll = () => {
    reload();
    pending.reload();
  };
  const approve = async (l) => {
    try {
      await api.post(`/team/leaves/${l.id}/approve`, {});
      toast.success(`Approved ${l.first_name}'s leave`);
      refreshCounts();
      reloadAll();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <>
      <Tabs value={status} onChange={setStatus} tabs={[
        { value: 'pending', label: 'Pending', count: pending.data?.length },
        { value: 'approved', label: 'Approved' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'all', label: 'All' },
      ]} />
      <Card padded={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.length ? (
          <EmptyState icon={ClipboardCheck} title={status === 'pending' ? 'All caught up!' : 'Nothing here'}
            description={status === 'pending' ? 'No leave requests from your team are waiting for you.' : undefined} />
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
                    <td className="whitespace-nowrap"><span className={cx('mr-2 inline-block size-2 rounded-full', (LEAVE_COLORS[l.color] || LEAVE_COLORS.blue).bg)} />{l.leave_type}</td>
                    <td className="whitespace-nowrap">{fmtDateRange(l.start_date, l.end_date)}</td>
                    <td className="whitespace-nowrap">{l.half_day ? 'Half day' : fmtDays(l.days)}</td>
                    <td className="max-w-[14rem]">
                      <p className="truncate" title={l.reason}>{l.reason || <span className="text-slate-400">—</span>}</p>
                      {l.review_note && <p className="truncate text-xs text-slate-500" title={l.review_note}>Note: {l.review_note}</p>}
                    </td>
                    <td>
                      <StatusBadge status={l.status} />
                      {l.reviewer_first_name && l.status !== 'pending' && <p className="mt-0.5 text-xs text-slate-500">by {fullName({ first_name: l.reviewer_first_name, last_name: l.reviewer_last_name })}</p>}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {l.status === 'pending' && (
                        <div className="flex justify-end gap-1">
                          <Button size="xs" variant="ghost" onClick={() => setReview(l)}>Review</Button>
                          <Button size="xs" variant="success" icon={Check} onClick={() => approve(l)} aria-label={`Approve ${fullName(l)}`}>Approve</Button>
                          <Button size="xs" variant="danger-ghost" icon={X} onClick={() => setReview(l)} aria-label={`Reject ${fullName(l)}`}>Reject</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <ReviewModal leave={review} base="/team/leaves" onClose={() => setReview(null)} onDone={reloadAll} />
    </>
  );
}

export default function Team() {
  const { settings, today } = useAuth();
  useDocumentTitle('My Team', settings?.company_name);
  const [tab, setTab] = useState('leaves');
  return (
    <div>
      <PageHeader title="My Team" subtitle="Approve leave for the people who report to you and see their attendance." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'leaves', label: 'Leave requests' },
        { value: 'today', label: 'Daily attendance' },
        { value: 'register', label: 'Monthly register' },
      ]} />
      {tab === 'leaves' && <TeamLeaves />}
      {tab === 'today' && <DailyView today={today} base="/team/attendance" readOnly />}
      {tab === 'register' && <RegisterView today={today} base="/team/attendance" readOnly />}
    </div>
  );
}
