import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtDays } from '../lib/format.js';
import { Alert, Button, Input, Modal, Select, Textarea, Toggle, useToast } from './ui.jsx';

/**
 * Leave application form. When `employees` is provided (admin mode) an employee picker is shown and the
 * request is recorded as approved on their behalf. Mount only while open (state is initialised on mount).
 */
export default function ApplyLeaveModal({ onClose, onSaved, balances, types, today, employees }) {
  const toast = useToast();
  const adminMode = !!employees;
  const [v, setV] = useState(() => ({
    employee_id: '', leave_type_id: types?.find((t) => t.active)?.id || '', start_date: '', end_date: '', half_day: false, reason: '',
  }));
  const [days, setDays] = useState(null);
  const [calcError, setCalcError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, val) => setV((s) => ({ ...s, [k]: val }));
  // leave types may finish loading after the modal opens
  useEffect(() => {
    if (!v.leave_type_id && types?.length) setV((s) => (s.leave_type_id ? s : { ...s, leave_type_id: types.find((t) => t.active)?.id || '' }));
  }, [types, v.leave_type_id]);

  const end = v.half_day ? v.start_date : v.end_date || v.start_date;
  useEffect(() => {
    setCalcError('');
    if (!v.start_date || !end || end < v.start_date) {
      setDays(null);
      return undefined;
    }
    let alive = true;
    const t = setTimeout(() => {
      api.get(`/leaves/calc?start_date=${v.start_date}&end_date=${end}&half_day=${v.half_day ? 1 : 0}`)
        .then((r) => alive && setDays(r.days))
        .catch((e) => alive && setCalcError(e.message));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [v.start_date, end, v.half_day]);

  const type = types?.find((t) => String(t.id) === String(v.leave_type_id));
  const bal = balances?.find((b) => String(b.leave_type_id) === String(v.leave_type_id));
  const insufficient = !adminMode && type?.is_paid && bal && days != null && days > bal.available;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (end < v.start_date) return setError('End date cannot be before start date');
    setBusy(true);
    try {
      const body = { leave_type_id: Number(v.leave_type_id), start_date: v.start_date, end_date: end, half_day: v.half_day, reason: v.reason };
      if (adminMode) await api.post('/admin/leaves', { ...body, employee_id: Number(v.employee_id) });
      else await api.post('/leaves', body);
      toast.success(adminMode ? 'Leave recorded' : 'Leave request submitted');
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={adminMode ? 'Record leave for an employee' : 'Apply for leave'}
      description={adminMode ? 'Recorded leave is approved immediately.' : 'Your request will be sent to the administrator for approval.'}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="leave-form" loading={busy} disabled={insufficient || days === 0}>{adminMode ? 'Record leave' : 'Submit request'}</Button>
        </>
      )}>
      <form id="leave-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        {adminMode && (
          <Select label="Employee" required value={v.employee_id} onChange={(e) => set('employee_id', e.target.value)}>
            <option value="">Select employee…</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.first_name} {e.last_name} ({e.emp_code})</option>)}
          </Select>
        )}
        <Select label="Leave type" required value={v.leave_type_id} onChange={(e) => set('leave_type_id', e.target.value)}>
          <option value="">Select…</option>
          {types?.filter((t) => t.active).map((t) => {
            const b = balances?.find((x) => x.leave_type_id === t.id);
            return <option key={t.id} value={t.id}>{t.name}{!adminMode && t.is_paid && b ? ` — ${b.available} available` : !t.is_paid ? ' (unpaid)' : ''}</option>;
          })}
        </Select>
        <Toggle checked={v.half_day} onChange={(c) => set('half_day', c)} label="Half day" description="Take only half of a single working day" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={v.half_day ? 'Date' : 'From'} type="date" required value={v.start_date}
            onChange={(e) => setV((s) => ({ ...s, start_date: e.target.value, end_date: s.end_date && s.end_date < e.target.value ? e.target.value : s.end_date }))} />
          {!v.half_day && (
            <Input label="To" type="date" required value={v.end_date || v.start_date} min={v.start_date || undefined} onChange={(e) => set('end_date', e.target.value)} />
          )}
        </div>
        {(days != null || calcError) && (
          <div className={`rounded-lg px-3 py-2 text-sm ${calcError || insufficient || days === 0 ? 'bg-rose-50 text-rose-700' : 'bg-brand-50 text-brand-800'}`}>
            {calcError || (days === 0
              ? 'The selected dates are weekends or holidays — no leave needed.'
              : <>This request uses <strong>{fmtDays(days)}</strong> (weekends and holidays excluded).{insufficient && <> You only have {bal.available} day(s) available.</>}</>)}
          </div>
        )}
        {v.start_date && today && v.start_date < today && !adminMode && (
          <p className="text-xs text-amber-700">Note: you are applying for past dates.</p>
        )}
        <Textarea label="Reason" placeholder="Optional — a short note for the approver" value={v.reason} onChange={(e) => set('reason', e.target.value)} maxLength={1000} />
      </form>
    </Modal>
  );
}
