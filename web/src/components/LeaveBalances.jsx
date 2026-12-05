import { LEAVE_COLORS, fmtNum } from '../lib/format.js';
import { EmptyState, cx } from './ui.jsx';

export default function LeaveBalances({ balances, compact = false }) {
  if (!balances?.length) return <EmptyState compact title="No leave types configured" />;
  return (
    <div className={cx('grid gap-3', compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 lg:grid-cols-4')}>
      {balances.map((b) => {
        const c = LEAVE_COLORS[b.color] || LEAVE_COLORS.blue;
        const pct = b.entitled ? Math.min(100, ((b.used + b.pending) / b.entitled) * 100) : 0;
        return (
          <div key={b.leave_type_id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-slate-600" title={b.name}>{b.name}</p>
              <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', c.soft)}>{b.code}</span>
            </div>
            {b.is_paid ? (
              <>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {fmtNum(b.available)}<span className="text-sm font-normal text-slate-400"> / {fmtNum(b.entitled)}</span>
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={cx('h-full rounded-full', c.bg)} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {fmtNum(b.used)} used{b.pending ? ` · ${fmtNum(b.pending)} pending` : ''}
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-2xl font-bold text-slate-900">{fmtNum(b.used)}<span className="text-sm font-normal text-slate-400"> taken</span></p>
                <p className="mt-3.5 text-xs text-slate-500">Unpaid · no limit{b.pending ? ` · ${fmtNum(b.pending)} pending` : ''}</p>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
