import { useState } from 'react';
import { Check, X, Receipt, Banknote } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { fmtDate, fmtMoney, fmtMonth, fullName } from '../../lib/format.js';
import {
  Avatar, Button, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, StatusBadge, TableWrap, Tabs, Textarea, useConfirm, useToast,
} from '../../components/ui.jsx';
import { refreshCounts } from '../../components/Layout.jsx';

export default function AdminExpenses() {
  const { settings } = useAuth();
  useDocumentTitle('Expense Approvals', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const cur = settings?.currency;
  const [status, setStatus] = useState('pending');
  const { data, loading, error, reload } = useApi(`/admin/expenses?status=${status}`);
  const pending = useApi('/admin/expenses?status=pending');
  const [reject, setReject] = useState(null);
  const [note, setNote] = useState('');

  const done = () => {
    reload();
    pending.reload();
    refreshCounts();
  };
  const approve = async (x) => {
    try {
      await api.post(`/admin/expenses/${x.id}/approve`, {});
      toast.success(`Approved ${fmtMoney(x.amount, cur)} for ${x.first_name}. It will be added to their next payslip.`);
      done();
    } catch (e) {
      toast.error(e);
    }
  };
  const doReject = async () => {
    try {
      await api.post(`/admin/expenses/${reject.id}/reject`, { review_note: note });
      toast.success('Claim rejected');
      setReject(null);
      done();
    } catch (e) {
      toast.error(e);
    }
  };
  const markPaid = async (x) => {
    if (!(await confirm({ title: 'Mark as paid?', message: `Use this if you reimbursed ${fullName(x)} ${fmtMoney(x.amount, cur)} directly (e.g. bank transfer). It will not be added to a payslip.`, confirmLabel: 'Mark as paid' }))) return;
    try {
      await api.post(`/admin/expenses/${x.id}/mark-paid`);
      toast.success('Marked as paid');
      done();
    } catch (e) {
      toast.error(e);
    }
  };
  const total = (data || []).reduce((a, x) => a + x.amount, 0);

  return (
    <div>
      <PageHeader title="Expense Approvals" subtitle="Approved claims are automatically reimbursed through the next payroll run." />
      <Tabs value={status} onChange={setStatus} tabs={[
        { value: 'pending', label: 'Pending', count: pending.data?.length },
        { value: 'approved', label: 'Approved (unpaid)' },
        { value: 'paid', label: 'Paid' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'all', label: 'All' },
      ]} />
      <Card padded={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.length ? (
          <EmptyState icon={Receipt} title={status === 'pending' ? 'No claims to review' : 'Nothing here'} />
        ) : (
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>Employee</th><th>Date</th><th>Category</th><th>Description</th><th className="text-right">Amount</th><th>Status</th><th /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((x) => (
                  <tr key={x.id}>
                    <td><div className="flex items-center gap-3"><Avatar person={x} size="sm" /><span className="font-medium text-slate-800">{fullName(x)}</span></div></td>
                    <td className="whitespace-nowrap">{fmtDate(x.date)}</td>
                    <td>{x.category}</td>
                    <td className="max-w-xs">
                      <p className="truncate" title={x.description}>{x.description}</p>
                      {x.review_note && <p className="truncate text-xs text-slate-500">Note: {x.review_note}</p>}
                    </td>
                    <td className="text-right font-medium whitespace-nowrap tabular-nums">{fmtMoney(x.amount, cur)}</td>
                    <td>
                      <StatusBadge status={x.status} />
                      {x.payslip_month && <p className="mt-0.5 text-[11px] text-slate-500">{x.status === 'paid' ? 'Paid via' : 'On draft'} {fmtMonth(x.payslip_month, false)}</p>}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {x.status === 'pending' && (
                        <div className="flex justify-end gap-1">
                          <Button size="xs" variant="success" icon={Check} onClick={() => approve(x)}>Approve</Button>
                          <Button size="xs" variant="danger-ghost" icon={X} onClick={() => { setNote(''); setReject(x); }}>Reject</Button>
                        </div>
                      )}
                      {x.status === 'approved' && <Button size="xs" variant="ghost" icon={Banknote} onClick={() => markPaid(x)}>Mark paid</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-semibold"><tr><td className="px-4 py-3" colSpan={4}>Total</td><td className="px-4 py-3 text-right tabular-nums">{fmtMoney(total, cur)}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </TableWrap>
        )}
      </Card>
      <Modal open={!!reject} onClose={() => setReject(null)} size="sm" title="Reject expense claim"
        description={reject ? `${fullName(reject)} · ${fmtMoney(reject.amount, cur)} · ${reject.category}` : ''}
        footer={<><Button variant="secondary" onClick={() => setReject(null)}>Cancel</Button><Button variant="danger" onClick={doReject}>Reject claim</Button></>}>
        <Textarea label="Reason (shown to employee)" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Modal>
    </div>
  );
}
