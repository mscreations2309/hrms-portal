import { Link } from 'react-router-dom';
import { Wallet, ChevronRight } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtMonth, fmtMoney, fmtNum } from '../lib/format.js';
import { Card, EmptyState, ErrorState, PageHeader, PageLoader } from '../components/ui.jsx';

export default function Payslips() {
  const { settings } = useAuth();
  useDocumentTitle('Payslips', settings?.company_name);
  const { data, loading, error, reload } = useApi('/payslips/my');
  const cur = settings?.currency;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader title="Payslips" subtitle="Your monthly salary statements. Open one to view, print or save as PDF." />
      {loading ? <PageLoader /> : !data.length ? (
        <Card><EmptyState icon={Wallet} title="No payslips yet" description="Payslips appear here once the administrator publishes payroll for a month." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((p) => (
            <Link key={p.id} to={`/payslips/${p.id}`} className="card group flex flex-col p-5 transition hover:border-brand-300 hover:shadow-md">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-slate-900">{fmtMonth(p.month)}</p>
                <ChevronRight className="size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">{fmtMoney(p.net_pay, cur)}</p>
              <p className="text-xs text-slate-500">Net pay · {fmtNum(p.paid_days)} paid days</p>
              <div className="mt-4 flex justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                <span>Gross {fmtMoney(p.gross, cur, { decimals: false })}</span>
                <span>Deductions {fmtMoney(p.total_deductions, cur, { decimals: false })}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
