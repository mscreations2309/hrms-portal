import { useEffect, useState } from 'react';
import { LogIn, LogOut, Home, Building2, CheckCircle2, Palmtree, PartyPopper } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtTime, fmtDuration, fmtDate, minutesSince } from '../lib/format.js';
import { Button, Skeleton, useToast, cx } from './ui.jsx';

function useNow(tz) {
  const fmt = () => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date());
  const [now, setNow] = useState(fmt);
  useEffect(() => {
    const t = setInterval(() => setNow(fmt()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tz]);
  return now;
}

export default function ClockCard({ onChange }) {
  const { settings } = useAuth();
  const toast = useToast();
  const { data, setData, loading, reload } = useApi('/attendance/today');
  const now = useNow(settings?.timezone || 'Asia/Kolkata');
  const [mode, setMode] = useState('office');
  const [busy, setBusy] = useState(false);

  const act = async (kind) => {
    setBusy(true);
    try {
      const rec = await api.post(`/attendance/${kind}`, kind === 'check-in' ? { work_mode: mode } : {});
      setData((d) => ({ ...d, record: rec }));
      toast.success(kind === 'check-in' ? `Checked in at ${fmtTime(rec.check_in)}. Have a great day!` : `Checked out at ${fmtTime(rec.check_out)}. See you tomorrow!`);
      onChange?.();
    } catch (e) {
      toast.error(e);
      reload();
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return <div className="card p-6"><Skeleton className="h-6 w-40" /><Skeleton className="mt-4 h-12 w-56" /><Skeleton className="mt-6 h-10 w-full" /></div>;
  }

  const rec = data.record;
  const checkedIn = !!rec?.check_in;
  const checkedOut = !!rec?.check_out;
  const worked = checkedOut ? rec.minutes : checkedIn ? minutesSince(rec.check_in, now.slice(0, 5)) : null;
  const late = checkedIn && settings?.office_start_time && rec.check_in > settings.office_start_time;

  return (
    <div className="card relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-500">{fmtDate(data.date, { weekday: true })}</p>
            <p className="mt-1 font-mono text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">{now}</p>
          </div>
          <div className={cx('rounded-full px-3 py-1 text-xs font-semibold',
            checkedOut ? 'bg-slate-100 text-slate-600' : checkedIn ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
            {checkedOut ? 'Day complete' : checkedIn ? 'Working' : 'Not checked in'}
          </div>
        </div>

        {data.holiday && !checkedIn && (
          <p className="mt-4 flex items-center gap-2 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-700"><PartyPopper className="size-4" /> Today is a holiday: {data.holiday}</p>
        )}
        {data.leave && !checkedIn && (
          <p className="mt-4 flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700"><Palmtree className="size-4" /> You are on {data.leave.half_day ? 'half-day ' : ''}{data.leave.name} today</p>
        )}

        <div className="mt-5 grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 text-center">
          <div>
            <p className="text-xs text-slate-500">Check in</p>
            <p className={cx('mt-0.5 text-sm font-semibold', late ? 'text-amber-600' : 'text-slate-800')}>{fmtTime(rec?.check_in)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Check out</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">{fmtTime(rec?.check_out)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Worked</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">{worked != null ? fmtDuration(worked) : '—'}</p>
          </div>
        </div>

        <div className="mt-5">
          {!checkedIn && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Work location">
                {[['office', 'Office', Building2], ['wfh', 'Work from home', Home]].map(([v, l, Icon]) => (
                  <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)}
                    className={cx('flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition',
                      mode === v ? 'border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
                    <Icon className="size-4" /> {l}
                  </button>
                ))}
              </div>
              <Button size="lg" className="w-full" icon={LogIn} loading={busy} onClick={() => act('check-in')}>Check in</Button>
            </div>
          )}
          {checkedIn && !checkedOut && (
            <Button size="lg" variant="secondary" className="w-full border-rose-200 text-rose-600 hover:bg-rose-50" icon={LogOut} loading={busy} onClick={() => act('check-out')}>
              Check out
            </Button>
          )}
          {checkedOut && (
            <p className="flex items-center justify-center gap-2 rounded-lg bg-emerald-50 py-2.5 text-sm font-medium text-emerald-700">
              <CheckCircle2 className="size-4" /> Attendance recorded for today{rec.work_mode === 'wfh' ? ' (WFH)' : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
