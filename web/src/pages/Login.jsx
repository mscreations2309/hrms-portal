import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Button, Input } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function Login() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState('');

  useEffect(() => {
    document.title = 'Sign in · HRMS';
    api.get('/settings/public').then((s) => setCompany(s.company_name)).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api.post('/auth/login', { email, password });
      await refresh();
      navigate(r.user.must_change_password ? '/change-password' : location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell company={company}>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h1>
      <p className="mt-1.5 text-sm text-slate-500">Sign in to {company || 'your HR portal'} to continue.</p>
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && <Alert type="error">{error}</Alert>}
        <Input label="Work email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required />
        <div className="relative">
          <Input label="Password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required inputClassName="pr-10" />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 bottom-2 p-0.5 text-slate-400 hover:text-slate-600" aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={busy} icon={LogIn} disabled={!email || !password}>Sign in</Button>
        <p className="text-center text-xs text-slate-500">Forgot your password? Ask your administrator to reset it.</p>
      </form>
    </AuthShell>
  );
}
