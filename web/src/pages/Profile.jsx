import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, KeyRound } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtDate, fullName, EMPLOYMENT_TYPES } from '../lib/format.js';
import {
  Alert, Avatar, Badge, Button, Card, DefinitionList, ErrorState, Input, Modal, PageHeader, PageLoader, Select, Textarea, useToast,
} from '../components/ui.jsx';

export const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// Mounted only while open, so the form starts from the latest profile.
function EditModal({ onClose, me, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState(() => ({
    phone: me.phone, address: me.address, emergency_contact_name: me.emergency_contact_name,
    emergency_contact_phone: me.emergency_contact_phone, blood_group: me.blood_group,
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const b = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.put('/me', v);
      toast.success('Profile updated');
      onSaved(r);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Edit personal details" description="Other details can only be changed by the administrator."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="me-form" loading={busy}>Save changes</Button></>}>
      <form id="me-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Phone" type="tel" {...b('phone')} />
          <Select label="Blood group" {...b('blood_group')}>{BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g || '—'}</option>)}</Select>
        </div>
        <Textarea label="Address" {...b('address')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Emergency contact name" {...b('emergency_contact_name')} />
          <Input label="Emergency contact phone" type="tel" {...b('emergency_contact_phone')} />
        </div>
      </form>
    </Modal>
  );
}

export default function Profile() {
  const { settings } = useAuth();
  useDocumentTitle('My Profile', settings?.company_name);
  const { data: me, setData, loading, error, reload } = useApi('/me');
  const [edit, setEdit] = useState(false);
  if (loading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const mask = (s) => (s ? `••••${s.slice(-4)}` : '');
  return (
    <div>
      <PageHeader title="My Profile" actions={(
        <>
          <Link to="/change-password"><Button variant="secondary" icon={KeyRound}>Change password</Button></Link>
          <Button icon={Pencil} onClick={() => setEdit(true)}>Edit details</Button>
        </>
      )} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:row-span-2">
          <div className="flex flex-col items-center py-4 text-center">
            <Avatar person={me} size="xl" />
            <h2 className="mt-4 text-lg font-semibold text-slate-900">{fullName(me)}</h2>
            <p className="text-sm text-slate-500">{me.designation || '—'}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              <Badge>{me.emp_code}</Badge>
              {me.department && <Badge color="brand">{me.department}</Badge>}
              {me.role === 'admin' && <Badge color="violet">Administrator</Badge>}
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-4">
            <DefinitionList cols={1} items={[['Email', me.email], ['Phone', me.phone], ['Joined', fmtDate(me.date_of_joining)]]} />
          </div>
        </Card>
        <Card title="Employment" className="lg:col-span-2">
          <DefinitionList items={[
            ['Employment type', EMPLOYMENT_TYPES[me.employment_type]], ['Date of joining', fmtDate(me.date_of_joining)],
            ['Department', me.department], ['Designation', me.designation],
            ['Reports to', me.manager_id ? fullName({ first_name: me.manager_first_name, last_name: me.manager_last_name }) : (me.role === 'admin' ? '' : 'Administrator')],
            ['PAN', me.pan], ['UAN', me.uan], ['Bank', me.bank_name], ['Account', mask(me.bank_account)], ['IFSC', me.bank_ifsc],
          ]} />
        </Card>
        <Card title="Personal" className="lg:col-span-2">
          <DefinitionList items={[
            ['Date of birth', me.dob ? fmtDate(me.dob) : ''], ['Gender', me.gender ? me.gender[0].toUpperCase() + me.gender.slice(1) : ''],
            ['Blood group', me.blood_group], ['Address', me.address],
            ['Emergency contact', me.emergency_contact_name], ['Emergency phone', me.emergency_contact_phone],
          ]} />
        </Card>
      </div>
      {edit && <EditModal onClose={() => setEdit(false)} me={me} onSaved={setData} />}
    </div>
  );
}
