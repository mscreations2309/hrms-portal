import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtMonth, fmtMoney, fmtDate, fmtNum, fullName, EMPLOYMENT_TYPES } from '../lib/format.js';
import { Badge, Button, ErrorState, PageLoader } from '../components/ui.jsx';

function Row({ label, value, cur, muted }) {
  return (
    <div className={`flex justify-between gap-4 py-1.5 text-sm ${muted ? 'text-slate-500' : 'text-slate-700'}`}>
      <span>{label}</span>
      <span className="tabular-nums">{fmtMoney(value, cur)}</span>
    </div>
  );
}

export default function PayslipView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useAuth();
  const { data: p, loading, error, reload } = useApi(`/payslips/${id}`);
  useDocumentTitle(p ? `Payslip ${fmtMonth(p.month)}` : 'Payslip', settings?.company_name);
  if (loading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const cur = p.company.currency;
  const e = p.employee;
  const earnings = [
    ['Basic salary', p.basic], ['House rent allowance', p.hra], ['Special allowance', p.special_allowance],
    ['Other allowance', p.other_allowance], ['Bonus / incentive', p.bonus],
  ].filter(([, v]) => v);
  const deductions = [
    ['Provident fund (employee)', p.pf], ['Professional tax', p.professional_tax], ['Income tax (TDS)', p.tds], ['Other deductions', p.other_deduction],
  ].filter(([, v]) => v);

  return (
    <div>
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-4" /> Back
        </button>
        <div className="flex items-center gap-2">
          {p.status === 'draft' && <Badge color="amber">Draft — not visible to employee</Badge>}
          <Button icon={Printer} onClick={() => window.print()}>Print / Save as PDF</Button>
        </div>
      </div>

      <article className="print-area card mx-auto max-w-3xl p-6 sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{p.company.company_name}</h1>
            {p.company.company_address && <p className="mt-1 max-w-sm text-xs whitespace-pre-line text-slate-500">{p.company.company_address}</p>}
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold tracking-widest text-slate-500 uppercase">Payslip</p>
            <p className="text-lg font-semibold text-slate-900">{fmtMonth(p.month)}</p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-x-8 gap-y-2 border-b border-slate-200 py-5 text-sm sm:grid-cols-3">
          {[
            ['Employee', fullName(e)], ['Employee code', e.emp_code], ['Designation', e.designation],
            ['Department', e.department], ['Date of joining', fmtDate(e.date_of_joining)], ['Employment', EMPLOYMENT_TYPES[e.employment_type]],
            ['PAN', e.pan], ['UAN', e.uan], ['Bank account', e.bank_account ? `${e.bank_name ? e.bank_name + ' · ' : ''}••••${e.bank_account.slice(-4)}` : ''],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="text-[11px] tracking-wide text-slate-500 uppercase">{k}</p>
              <p className="font-medium text-slate-800">{v || '—'}</p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-3 gap-4 border-b border-slate-200 py-4 text-center text-sm">
          <div><p className="text-[11px] tracking-wide text-slate-500 uppercase">Days in month</p><p className="font-semibold">{p.days_in_month}</p></div>
          <div><p className="text-[11px] tracking-wide text-slate-500 uppercase">Paid days</p><p className="font-semibold">{fmtNum(p.paid_days)}</p></div>
          <div><p className="text-[11px] tracking-wide text-slate-500 uppercase">Loss of pay days</p><p className="font-semibold">{fmtNum(p.lop_days)}</p></div>
        </section>

        <section className="grid gap-8 py-5 sm:grid-cols-2">
          <div>
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Earnings</h2>
            {earnings.length ? earnings.map(([l, v]) => <Row key={l} label={l} value={v} cur={cur} />) : <p className="text-sm text-slate-400">—</p>}
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold"><span>Gross earnings</span><span className="tabular-nums">{fmtMoney(p.gross, cur)}</span></div>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Deductions</h2>
            {deductions.length ? deductions.map(([l, v]) => <Row key={l} label={l} value={v} cur={cur} />) : <p className="py-1.5 text-sm text-slate-400">No deductions</p>}
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold"><span>Total deductions</span><span className="tabular-nums">{fmtMoney(p.total_deductions, cur)}</span></div>
          </div>
        </section>

        {p.reimbursement > 0 && (
          <section className="border-t border-slate-200 py-4">
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Reimbursements</h2>
            {p.expenses.map((x) => <Row key={x.id} label={`${fmtDate(x.date)} · ${x.category}${x.description ? ` — ${x.description}` : ''}`} value={x.amount} cur={cur} muted />)}
            <div className="mt-1 flex justify-between text-sm font-semibold"><span>Total reimbursement</span><span className="tabular-nums">{fmtMoney(p.reimbursement, cur)}</span></div>
          </section>
        )}

        <section className="rounded-xl bg-slate-900 px-5 py-4 text-white print:border print:border-slate-900 print:bg-white print:text-slate-900">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-medium opacity-80">Net pay</span>
            <span className="text-2xl font-bold tabular-nums">{fmtMoney(p.net_pay, cur)}</span>
          </div>
          <p className="mt-1 text-xs opacity-70">{p.net_pay_words}</p>
        </section>
        {p.note && <p className="mt-4 text-sm text-slate-600"><span className="font-medium">Note:</span> {p.note}</p>}
        <p className="mt-8 text-center text-[11px] text-slate-400">This is a computer-generated payslip and does not require a signature.</p>
      </article>
    </div>
  );
}
