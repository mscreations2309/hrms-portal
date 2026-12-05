import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { EMPLOYMENT_TYPES } from '../../lib/format.js';
import { Alert, Button, Card, ErrorState, Input, PageHeader, PageLoader, Select, Textarea, useToast } from '../../components/ui.jsx';
import TempPasswordModal from '../../components/TempPasswordModal.jsx';
import { BLOOD_GROUPS } from '../Profile.jsx';

const FIELDS = ['emp_code', 'first_name', 'last_name', 'email', 'phone', 'department_id', 'manager_id', 'designation', 'employment_type', 'date_of_joining',
  'date_of_exit', 'dob', 'gender', 'blood_group', 'address', 'emergency_contact_name', 'emergency_contact_phone', 'bank_name', 'bank_account',
  'bank_ifsc', 'pan', 'uan'];

export default function EmployeeForm() {
  const { id } = useParams();
  const editing = !!id;
  const { settings, today } = useAuth();
  useDocumentTitle(editing ? 'Edit employee' : 'Add employee', settings?.company_name);
  const navigate = useNavigate();
  const toast = useToast();
  const depts = useApi('/departments');
  const people = useApi('/employees?status=active');
  const existing = useApi(editing ? `/employees/${id}` : null);
  const nextCode = useApi(editing ? null : '/employees/next-code');
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  useEffect(() => {
    if (editing && existing.data) {
      setV(Object.fromEntries(FIELDS.map((f) => [f, existing.data[f] ?? ''])));
    } else if (!editing && !v) {
      setV({ ...Object.fromEntries(FIELDS.map((f) => [f, ''])), employment_type: 'full_time', date_of_joining: today });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, existing.data]);
  useEffect(() => {
    if (nextCode.data && v && !v.emp_code) setV((s) => ({ ...s, emp_code: nextCode.data.emp_code }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextCode.data, v === null]);

  if (existing.error) return <ErrorState error={existing.error} onRetry={existing.reload} />;
  if (!v || (editing && existing.loading)) return <PageLoader />;

  const b = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const body = { ...v, department_id: v.department_id ? Number(v.department_id) : null, manager_id: v.manager_id ? Number(v.manager_id) : null };
    for (const k of ['dob', 'date_of_exit']) if (!body[k]) body[k] = null;
    if (!editing) delete body.date_of_exit;
    try {
      if (editing) {
        await api.put(`/employees/${id}`, body);
        toast.success('Employee updated');
        navigate(`/admin/employees/${id}`);
      } else {
        const r = await api.post('/employees', body);
        setCreated(r);
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        back={<Link to={editing ? `/admin/employees/${id}` : '/admin/employees'} className="mb-2 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="size-4" /> Back</Link>}
        title={editing ? 'Edit employee' : 'Add employee'}
        subtitle={editing ? `${existing.data.first_name} ${existing.data.last_name} · ${existing.data.emp_code}` : 'A temporary password will be generated for their first sign-in.'} />
      <form onSubmit={submit} className="space-y-6">
        {error && <Alert type="error">{error}</Alert>}
        <Card title="Basic information">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Input label="First name" required {...b('first_name')} autoFocus={!editing} />
            <Input label="Last name" {...b('last_name')} />
            <Input label="Employee code" required hint="Letters, numbers and dashes" {...b('emp_code')} />
            <Input label="Work email" type="email" required hint="Used to sign in" {...b('email')} />
            <Input label="Phone" type="tel" {...b('phone')} />
          </div>
        </Card>
        <Card title="Job details">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select label="Department" {...b('department_id')}>
              <option value="">— None —</option>
              {(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
            <Input label="Designation" placeholder="e.g. Software Engineer" {...b('designation')} />
            <Select label="Reporting manager" hint="Approves this person's leave. If none, the administrator does." {...b('manager_id')}>
              <option value="">— None (administrator) —</option>
              {(people.data || []).filter((p) => String(p.id) !== String(id)).map((p) => (
                <option key={p.id} value={p.id}>{`${p.first_name} ${p.last_name}`.trim()}{p.designation ? ` · ${p.designation}` : ''}</option>
              ))}
            </Select>
            <Select label="Employment type" {...b('employment_type')}>
              {Object.entries(EMPLOYMENT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
            <Input label="Date of joining" type="date" required {...b('date_of_joining')} />
            {editing && <Input label="Date of exit" type="date" hint="Last working day (if leaving)" min={v.date_of_joining} {...b('date_of_exit')} />}
          </div>
        </Card>
        <Card title="Personal details">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Input label="Date of birth" type="date" max={today} {...b('dob')} />
            <Select label="Gender" {...b('gender')}>
              <option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
            </Select>
            <Select label="Blood group" {...b('blood_group')}>{BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g || '—'}</option>)}</Select>
            <Textarea label="Address" className="sm:col-span-2 lg:col-span-3" rows={2} {...b('address')} />
            <Input label="Emergency contact name" {...b('emergency_contact_name')} />
            <Input label="Emergency contact phone" type="tel" {...b('emergency_contact_phone')} />
          </div>
        </Card>
        <Card title="Bank & statutory" subtitle="Used on payslips and payroll exports">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Input label="Bank name" {...b('bank_name')} />
            <Input label="Account number" inputMode="numeric" {...b('bank_account')} />
            <Input label="IFSC" {...b('bank_ifsc')} />
            <Input label="PAN" {...b('pan')} />
            <Input label="UAN (PF)" {...b('uan')} />
          </div>
        </Card>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
          <Button type="submit" loading={busy}>{editing ? 'Save changes' : 'Create employee'}</Button>
        </div>
      </form>
      <TempPasswordModal open={!!created} email={created?.employee.email} password={created?.temporary_password}
        title="Employee created" onClose={() => navigate(`/admin/employees/${created.employee.id}?tab=salary`)} />
    </div>
  );
}
