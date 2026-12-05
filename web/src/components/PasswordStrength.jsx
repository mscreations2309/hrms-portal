import { cx } from './ui.jsx';

export function scorePassword(pw) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}

export default function PasswordStrength({ password }) {
  if (!password) return null;
  const s = scorePassword(password);
  const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['bg-rose-500', 'bg-rose-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-600'];
  return (
    <div className="mt-2">
      <div className="flex gap-1">
        {[0, 1, 2, 3].map((i) => <div key={i} className={cx('h-1 flex-1 rounded-full', i < s ? colors[s] : 'bg-slate-200')} />)}
      </div>
      <p className="mt-1 text-xs text-slate-500">{labels[s]}</p>
    </div>
  );
}
