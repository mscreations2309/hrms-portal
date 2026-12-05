// Visual vocabulary for daily attendance status codes returned by the API.
export const CODES = {
  P: { label: 'Present', short: 'P', cls: 'bg-emerald-100 text-emerald-800', cell: 'bg-emerald-50' },
  HD: { label: 'Half day', short: 'HD', cls: 'bg-amber-100 text-amber-800', cell: 'bg-amber-50/70' },
  A: { label: 'Absent', short: 'A', cls: 'bg-rose-100 text-rose-700', cell: 'bg-rose-50' },
  L: { label: 'Paid leave', short: 'L', cls: 'bg-blue-100 text-blue-800', cell: 'bg-blue-50' },
  LH: { label: 'Half-day leave', short: 'L½', cls: 'bg-blue-100 text-blue-800', cell: 'bg-blue-50/60' },
  U: { label: 'Unpaid leave', short: 'U', cls: 'bg-slate-200 text-slate-700', cell: 'bg-slate-100' },
  UH: { label: 'Half unpaid leave', short: 'U½', cls: 'bg-slate-200 text-slate-700', cell: 'bg-slate-50' },
  H: { label: 'Holiday', short: 'H', cls: 'bg-violet-100 text-violet-700', cell: 'bg-violet-50/70' },
  W: { label: 'Weekly off', short: 'W', cls: 'bg-slate-100 text-slate-500', cell: 'bg-slate-50' },
  M: { label: 'Not marked', short: '?', cls: 'bg-orange-100 text-orange-700', cell: '' },
  T: { label: 'Today', short: '•', cls: 'bg-brand-100 text-brand-700', cell: '' },
  F: { label: 'Upcoming', short: '', cls: 'text-slate-300', cell: '' },
  N: { label: 'Not employed', short: '–', cls: 'text-slate-300', cell: 'bg-slate-50/50' },
};

export function Legend({ codes = ['P', 'HD', 'L', 'U', 'A', 'H', 'W', 'M'] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
      {codes.map((c) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-[10px] font-bold ${CODES[c].cls}`}>{CODES[c].short}</span>
          {CODES[c].label}
        </span>
      ))}
    </div>
  );
}
