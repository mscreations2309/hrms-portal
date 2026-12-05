const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function fmtDate(d, { weekday = false, year = true } = {}) {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  const base = `${String(day).padStart(2, '0')} ${MONTHS[m - 1]}${year ? ' ' + y : ''}`;
  return weekday ? `${WEEKDAYS[dow(d)]}, ${base}` : base;
}
export function fmtDateRange(a, b) {
  if (!b || a === b) return fmtDate(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${a.slice(8)}–${fmtDate(b)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${fmtDate(a, { year: false })} – ${fmtDate(b)}`;
  return `${fmtDate(a)} – ${fmtDate(b)}`;
}
export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function fmtMonth(m, long = true) {
  if (!m) return '—';
  const [y, mm] = m.split('-').map(Number);
  return `${(long ? MONTHS_LONG : MONTHS)[mm - 1]} ${y}`;
}
export function fmtTime(t) {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}
export function fmtDuration(minutes) {
  if (minutes == null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}
export function fmtMoney(n, currency = 'INR', { decimals = true } = {}) {
  const v = Number(n || 0);
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency', currency, minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0,
    }).format(v);
  } catch {
    return v.toFixed(2);
  }
}
export const fmtDays = (n) => {
  const v = Number(n || 0);
  return `${Number.isInteger(v) ? v : v.toFixed(1)} day${v === 1 ? '' : 's'}`;
};
export const fmtNum = (n) => {
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

export function addDays(d, n) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export const dow = (d) => new Date(d.slice(0, 10) + 'T00:00:00Z').getUTCDay();
export function shiftMonth(m, n) {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export const fullName = (e) => (e ? `${e.first_name || ''} ${e.last_name || ''}`.trim() : '');
export function initials(e) {
  const n = typeof e === 'string' ? e : fullName(e);
  return n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}
export function relativeDay(d, today) {
  if (d === today) return 'Today';
  if (d === addDays(today, 1)) return 'Tomorrow';
  const diff = Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
  if (diff > 1 && diff < 7) return `In ${diff} days`;
  return fmtDate(d, { weekday: true });
}
export function greeting(time) {
  const h = Number((time || '12:00').slice(0, 2));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
export const EMPLOYMENT_TYPES = {
  full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', intern: 'Intern', consultant: 'Consultant',
};
export function minutesSince(hhmm, nowHHMM) {
  if (!hhmm || !nowHHMM) return null;
  const [h1, m1] = hhmm.split(':').map(Number);
  const [h2, m2] = nowHHMM.split(':').map(Number);
  return Math.max(0, h2 * 60 + m2 - (h1 * 60 + m1));
}
export const LEAVE_COLORS = {
  blue: { bg: 'bg-blue-500', soft: 'bg-blue-50 text-blue-700', ring: 'ring-blue-200' },
  rose: { bg: 'bg-rose-500', soft: 'bg-rose-50 text-rose-700', ring: 'ring-rose-200' },
  emerald: { bg: 'bg-emerald-500', soft: 'bg-emerald-50 text-emerald-700', ring: 'ring-emerald-200' },
  amber: { bg: 'bg-amber-500', soft: 'bg-amber-50 text-amber-800', ring: 'ring-amber-200' },
  violet: { bg: 'bg-violet-500', soft: 'bg-violet-50 text-violet-700', ring: 'ring-violet-200' },
  cyan: { bg: 'bg-cyan-500', soft: 'bg-cyan-50 text-cyan-700', ring: 'ring-cyan-200' },
  slate: { bg: 'bg-slate-500', soft: 'bg-slate-100 text-slate-700', ring: 'ring-slate-200' },
  orange: { bg: 'bg-orange-500', soft: 'bg-orange-50 text-orange-700', ring: 'ring-orange-200' },
};
