import { useState } from 'react';
import { Plus, CalendarDays, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtDate, WEEKDAYS_LONG, dow } from '../lib/format.js';
import {
  Alert, Badge, Button, Card, EmptyState, ErrorState, IconButton, Input, Modal, PageHeader, PageLoader, Toggle, useConfirm, useToast, cx,
} from '../components/ui.jsx';

function HolidayModal({ open, onClose, onSaved, holiday, year }) {
  const toast = useToast();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (open && !v) setV(holiday ? { ...holiday, optional: !!holiday.optional } : { date: `${year}-01-01`, name: '', optional: false });
  const close = () => {
    setV(null);
    setError('');
    onClose();
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (holiday) await api.put(`/admin/holidays/${holiday.id}`, v);
      else await api.post('/admin/holidays', v);
      toast.success(holiday ? 'Holiday updated' : 'Holiday added');
      onSaved();
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={close} title={holiday ? 'Edit holiday' : 'Add holiday'} size="sm"
      footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="hol-form" loading={busy}>Save</Button></>}>
      {v && (
        <form id="hol-form" onSubmit={submit} className="space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Input label="Holiday name" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Diwali" />
          <Input label="Date" type="date" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
          <Toggle checked={v.optional} onChange={(c) => setV({ ...v, optional: c })} label="Optional / restricted holiday"
            description="Shown on the calendar, but it is still a working day (employees take leave if they want it off)." />
        </form>
      )}
    </Modal>
  );
}

export default function Holidays() {
  const { settings, today, isAdmin } = useAuth();
  useDocumentTitle('Holidays', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [modal, setModal] = useState(null);
  const { data, loading, error, reload } = useApi(`/holidays?year=${year}`);

  const remove = async (h) => {
    if (!(await confirm({ title: 'Delete holiday?', message: `${h.name} on ${fmtDate(h.date)} will be removed from the calendar.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api.del(`/admin/holidays/${h.id}`);
      toast.success('Holiday deleted');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  const upcoming = (data || []).find((h) => h.date >= today);

  return (
    <div>
      <PageHeader title="Holiday Calendar" subtitle="Company holidays for the year. These days are not counted as leave."
        actions={(
          <>
            <select className="input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
              {[year - 1, year, year + 1].filter((y, i, a) => a.indexOf(y) === i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            {isAdmin && <Button icon={Plus} onClick={() => setModal({})}>Add holiday</Button>}
          </>
        )} />
      <Card padded={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.length ? (
          <EmptyState icon={CalendarDays} title={`No holidays for ${year}`}
            description={isAdmin ? 'Add your company holiday list so leave calculations skip these days.' : 'The administrator has not published holidays for this year yet.'}
            action={isAdmin && <Button icon={Plus} onClick={() => setModal({})}>Add holiday</Button>} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((h) => {
              const past = h.date < today;
              return (
                <li key={h.id} className={cx('flex items-center gap-4 px-5 py-3.5', past && 'opacity-55')}>
                  <div className={cx('flex size-12 shrink-0 flex-col items-center justify-center rounded-xl', upcoming?.id === h.id ? 'bg-brand-600 text-white' : 'bg-violet-50 text-violet-700')}>
                    <span className="text-[10px] leading-none font-semibold uppercase">{fmtDate(h.date).split(' ')[1]}</span>
                    <span className="text-lg leading-tight font-bold">{h.date.slice(8)}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800">{h.name}</p>
                    <p className="text-sm text-slate-500">{WEEKDAYS_LONG[dow(h.date)]}</p>
                  </div>
                  {h.optional ? <Badge color="amber">Optional</Badge> : null}
                  {upcoming?.id === h.id && <Badge color="brand">Next</Badge>}
                  {isAdmin && (
                    <div className="flex gap-1">
                      <IconButton icon={Pencil} label="Edit holiday" onClick={() => setModal({ holiday: h })} />
                      <IconButton icon={Trash2} label="Delete holiday" variant="danger-ghost" onClick={() => remove(h)} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {isAdmin && <HolidayModal open={!!modal} holiday={modal?.holiday} year={year} onClose={() => setModal(null)} onSaved={reload} />}
    </div>
  );
}
