import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Button, Input, useForm, useToast } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';
import PasswordStrength from '../components/PasswordStrength.jsx';

export default function ChangePassword() {
  const { user, settings, refresh, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const forced = !!user?.must_change_password;
  const { values, bind } = useForm({ current_password: '', new_password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Change password · HRMS'; }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (values.new_password !== values.confirm) return setError('New passwords do not match');
    setBusy(true);
    try {
      await api.post('/auth/change-password', values);
      await refresh();
      toast.success('Password changed successfully');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell company={settings?.company_name}>
      {!forced && (
        <button type="button" onClick={() => navigate(-1)} className="mb-6 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-4" /> Back
        </button>
      )}
      <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-brand-50"><KeyRound className="size-6 text-brand-600" /></div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">{forced ? 'Set your new password' : 'Change password'}</h1>
      <p className="mt-1.5 text-sm text-slate-500">
        {forced ? 'For your security, please replace the temporary password you were given.' : 'Other devices will be signed out after the change.'}
      </p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <Input label={forced ? 'Temporary password' : 'Current password'} type="password" autoComplete="current-password" required autoFocus {...bind('current_password')} />
        <div>
          <Input label="New password" type="password" autoComplete="new-password" required hint="At least 8 characters with letters and numbers" {...bind('new_password')} />
          <PasswordStrength password={values.new_password} />
        </div>
        <Input label="Confirm new password" type="password" autoComplete="new-password" required {...bind('confirm')}
          error={values.confirm && values.confirm !== values.new_password ? 'Passwords do not match' : ''} />
        <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
        {forced && <button type="button" onClick={logout} className="w-full text-center text-sm text-slate-500 hover:text-slate-800">Sign out</button>}
      </form>
    </AuthShell>
  );
}
