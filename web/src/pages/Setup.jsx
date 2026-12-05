import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Rocket } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Button, Input, useForm } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';
import PasswordStrength from '../components/PasswordStrength.jsx';

export default function Setup() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const tz = detected === 'Asia/Calcutta' ? 'Asia/Kolkata' : detected;
  const { values, bind } = useForm({ company_name: '', first_name: '', last_name: '', email: '', password: '', confirm: '', designation: 'Founder', setup_key: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Set up · HRMS'; }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (values.password !== values.confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api.post('/setup', { ...values, timezone: tz });
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell company={values.company_name}>
      <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
        <Rocket className="size-3.5" /> First-time setup
      </div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Set up your HR portal</h1>
      <p className="mt-1.5 text-sm text-slate-500">Create your company and the administrator account. You can change everything later in Settings.</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <Input label="Company name" required autoFocus placeholder="Acme Technologies Pvt Ltd" {...bind('company_name')} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Your first name" required {...bind('first_name')} />
          <Input label="Last name" {...bind('last_name')} />
        </div>
        <Input label="Designation" {...bind('designation')} />
        <Input label="Admin email" type="email" required autoComplete="username" {...bind('email')} />
        <div>
          <Input label="Password" type="password" required autoComplete="new-password" hint="At least 8 characters with letters and numbers" {...bind('password')} />
          <PasswordStrength password={values.password} />
        </div>
        <Input label="Confirm password" type="password" required autoComplete="new-password" {...bind('confirm')}
          error={values.confirm && values.confirm !== values.password ? 'Passwords do not match' : ''} />
        <details className="text-sm text-slate-500">
          <summary className="cursor-pointer select-none">Have a setup key?</summary>
          <Input className="mt-2" label="Setup key" hint="Only needed if your server was configured with SETUP_KEY" {...bind('setup_key')} />
        </details>
        <p className="text-xs text-slate-500">Timezone detected: <span className="font-medium text-slate-700">{tz}</span></p>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create company &amp; sign in</Button>
      </form>
    </AuthShell>
  );
}
