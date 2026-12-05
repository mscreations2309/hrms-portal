import { useState } from 'react';
import { Plus, Receipt } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtDate, fmtMoney, fmtMonth } from '../lib/format.js';
import {
  Alert, Button, Card, EmptyState, ErrorState, Input, Modal, PageHeader, PageLoader, Select, StatCard, StatusBadge, TableWrap, Textarea,
  useConfirm, useForm, useToast,
} from '../components/ui.jsx';

// Mounted only while open, so the form starts fresh each time.
function ClaimModal({ onClose, onSaved, categories, today }) {
  const toast = useToast();
  const { values, bind } = useForm({ date: today, category: categories[0] || '', amount: '', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/expenses', { ...values, amount: Number(values.amount) });
      toast.success('Expense claim submitted');
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="New expense claim" description="Approved claims are reimbursed with your next payslip."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="claim-form" loading={busy}>Submit claim</Button></>}>
      <form id="claim-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Date of expense" type="date" required max={today} {...bind('date')} />
          <Input label="Amount" type="number" min="1" step="0.01" required inputMode="decimal" placeholder="0.00" {...bind('amount')} />
        </div>
        <Select label="Category" required {...bind('category')}>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Textarea label="Description" required placeholder="What was this expense for?" maxLength={500} {...bind('description')} />
        <p className="text-xs text-slate-500">Keep your receipts — the administrator may ask for them before approving.</p>
      </form>
    </Modal>
  );
}

export default function Expenses() {
  const { settings, today } = useAuth();
  useDocumentTitle('Expense Claims', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const { data, loading, error, reload } = useApi('/expenses/my');
  const cur = settings?.currency;
  const categories = (settings?.expense_categories || 'Other').split(',').map((c) => c.trim()).filter(Boolean);

  const withdraw = async (x) => {
    if (!(await confirm({ title: 'Withdraw claim?', message: `Your claim of ${fmtMoney(x.amount, cur)} will be removed.`, confirmLabel: 'Withdraw', danger: true }))) return;
    try {
      await api.del(`/expenses/${x.id}`);
      toast.success('Claim withdrawn');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  if (error) return <ErrorState error={error} onRetry={reload} />;
  const sum = (st) => (data || []).filter((x) => st.includes(x.status)).reduce((a, x) => a + x.amount, 0);

  return (
    <div>
      <PageHeader title="Expense Claims" subtitle="Claim reimbursement for work-related expenses."
        actions={<Button icon={Plus} onClick={() => setOpen(true)}>New claim</Button>} />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Pending approval" value={fmtMoney(sum(['pending']), cur, { decimals: false })} tone="amber" />
        <StatCard label="Approved, awaiting payout" value={fmtMoney(sum(['approved']), cur, { decimals: false })} tone="brand" />
        <StatCard label="Reimbursed" value={fmtMoney(sum(['paid']), cur, { decimals: false })} tone="green" />
      </div>
      <Card padded={false}>
        {loading ? <PageLoader /> : !data.length ? (
          <EmptyState icon={Receipt} title="No claims yet" description="Submit travel, food, internet or other work expenses for reimbursement."
            action={<Button icon={Plus} onClick={() => setOpen(true)}>New claim</Button>} />
        ) : (
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>Date</th><th>Category</th><th>Description</th><th className="text-right">Amount</th><th>Status</th><th /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((x) => (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap">{fmtDate(x.date)}</td>
                    <td>{x.category}</td>
                    <td className="max-w-xs">
                      <p className="truncate" title={x.description}>{x.description}</p>
                      {x.review_note && <p className="truncate text-xs text-slate-500">Admin: {x.review_note}</p>}
                    </td>
                    <td className="text-right font-medium whitespace-nowrap tabular-nums">{fmtMoney(x.amount, cur)}</td>
                    <td>
                      <StatusBadge status={x.status} />
                      {x.payslip_month && <p className="mt-0.5 text-[11px] text-slate-500">{x.status === 'paid' ? 'Paid in' : 'With'} {fmtMonth(x.payslip_month, false)} payslip</p>}
                    </td>
                    <td className="text-right">{x.status === 'pending' && <Button size="xs" variant="danger-ghost" onClick={() => withdraw(x)}>Withdraw</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      {open && <ClaimModal onClose={() => setOpen(false)} onSaved={reload} categories={categories} today={today} />}
    </div>
  );
}
