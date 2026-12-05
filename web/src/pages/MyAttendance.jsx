import { useState } from 'react';
import { Home } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtTime, fmtDuration, fmtNum } from '../lib/format.js';
import { Card, ErrorState, MonthPicker, PageHeader, PageLoader, StatCard, cx } from '../components/ui.jsx';
import MonthCalendar from '../components/MonthCalendar.jsx';
import ClockCard from '../components/ClockCard.jsx';
import { CODES, Legend } from '../components/attendanceCodes.jsx';

export default function MyAttendance() {
  const { settings, today } = useAuth();
  useDocumentTitle('My Attendance', settings?.company_name);
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data, loading, error, reload } = useApi(`/attendance/my?month=${month}`);

  const byDate = Object.fromEntries((data?.days || []).map((d) => [d.date, d]));
  const worked = (data?.days || []).filter((d) => d.attendance?.minutes);
  const avg = worked.length ? Math.round(worked.reduce((a, d) => a + d.attendance.minutes, 0) / worked.length) : null;
  const s = data?.summary;

  return (
    <div>
      <PageHeader title="My Attendance" subtitle="Your daily check-ins, leave and holidays at a glance."
        actions={<MonthPicker value={month} onChange={setMonth} max={today.slice(0, 7)} />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <ClockCard onChange={reload} />
          {s && (
            <div className="grid grid-cols-2 gap-4">
              <StatCard label="Days present" value={fmtNum(s.present + s.half_day * 0.5)} tone="green" />
              <StatCard label="Leave taken" value={fmtNum(s.leave + s.unpaid_leave)} tone="brand" />
              <StatCard label="Work from home" value={s.wfh} tone="cyan" />
              <StatCard label="Avg. hours / day" value={avg != null ? fmtDuration(avg) : '—'} tone="violet" />
            </div>
          )}
        </div>
        <div className="lg:col-span-2">
          <Card padded>
            {error ? <ErrorState error={error} onRetry={reload} /> : loading || !data ? <PageLoader /> : (
              <>
                <MonthCalendar
                  month={month}
                  today={today}
                  dayClass={(d) => CODES[byDate[d]?.code]?.cell}
                  renderDay={(d) => {
                    const day = byDate[d];
                    if (!day) return null;
                    const c = CODES[day.code];
                    const a = day.attendance;
                    return (
                      <div className="space-y-0.5 text-[11px] leading-tight">
                        {day.code !== 'F' && day.code !== 'T' && (
                          <span className={cx('inline-block rounded px-1 font-semibold', c.cls)}>{c.short === '?' ? 'Not marked' : c.label}</span>
                        )}
                        {a?.check_in && (
                          <p className="hidden text-slate-600 sm:block">{fmtTime(a.check_in)}{a.check_out ? `–${fmtTime(a.check_out)}` : ''}</p>
                        )}
                        {a?.work_mode === 'wfh' && <p className="flex items-center gap-0.5 text-cyan-700"><Home className="size-3" />WFH</p>}
                        {day.holiday && <p className="truncate text-violet-700" title={day.holiday}>{day.holiday}</p>}
                      </div>
                    );
                  }}
                />
                <div className="mt-4"><Legend /></div>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
