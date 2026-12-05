import { WEEKDAYS, addDays, dow } from '../lib/format.js';
import { cx } from './ui.jsx';

/** Generic month grid. renderDay(date) returns cell content; dayClass(date) optional extra classes. */
export default function MonthCalendar({ month, renderDay, dayClass, today, weekStartsOn = 1 }) {
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (dow(first) - weekStartsOn + 7) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 0; d < daysInMonth; d++) cells.push(addDays(first, d));
  while (cells.length % 7) cells.push(null);
  const headers = [...WEEKDAYS.slice(weekStartsOn), ...WEEKDAYS.slice(0, weekStartsOn)];
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
        {headers.map((h) => <div key={h} className="py-2 text-center text-xs font-semibold tracking-wide text-slate-500 uppercase">{h}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d, i) => (
          <div key={d || `x${i}`} className={cx(
            'min-h-20 border-slate-100 p-1.5 sm:min-h-24 sm:p-2',
            i % 7 !== 6 && 'border-r', i < cells.length - 7 && 'border-b',
            !d && 'bg-slate-50/50', d && dayClass?.(d),
          )}>
            {d && (
              <>
                <span className={cx('inline-flex size-6 items-center justify-center rounded-full text-xs font-medium',
                  d === today ? 'bg-brand-600 text-white' : 'text-slate-600')}>{Number(d.slice(8))}</span>
                <div className="mt-1">{renderDay(d)}</div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
