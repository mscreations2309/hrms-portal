import { useMemo, useState } from 'react';
import { Search, Mail, Phone, Cake, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fullName } from '../lib/format.js';
import { Avatar, Badge, Card, EmptyState, ErrorState, PageHeader, PageLoader } from '../components/ui.jsx';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Directory() {
  const { settings } = useAuth();
  useDocumentTitle('Team Directory', settings?.company_name);
  const { data, loading, error, reload } = useApi('/directory');
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return data || [];
    return (data || []).filter((e) => [fullName(e), e.email, e.designation, e.department, e.emp_code].some((v) => v?.toLowerCase().includes(s)));
  }, [data, q]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader title="Team Directory" subtitle={data ? `${data.length} people at ${settings?.company_name}` : ''} />
      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search by name, role, department…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search directory" />
      </div>
      {loading ? <PageLoader /> : !filtered.length ? (
        <Card><EmptyState icon={Users} title="No one found" description="Try a different search." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((e) => (
            <div key={e.id} className="card p-5">
              <div className="flex items-center gap-3">
                <Avatar person={e} size="lg" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{fullName(e)}</p>
                  <p className="truncate text-sm text-slate-500">{e.designation || '—'}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {e.department && <Badge color="brand">{e.department}</Badge>}
                {e.role === 'admin' && <Badge color="violet">Admin</Badge>}
                <Badge>{e.emp_code}</Badge>
              </div>
              <div className="mt-4 space-y-1.5 text-sm">
                <a href={`mailto:${e.email}`} className="flex items-center gap-2 truncate text-slate-600 hover:text-brand-600"><Mail className="size-4 shrink-0 text-slate-400" />{e.email}</a>
                {e.phone && <a href={`tel:${e.phone}`} className="flex items-center gap-2 text-slate-600 hover:text-brand-600"><Phone className="size-4 shrink-0 text-slate-400" />{e.phone}</a>}
                {e.manager_id && <p className="truncate text-xs text-slate-500">Reports to {fullName({ first_name: e.manager_first_name, last_name: e.manager_last_name })}</p>}
                {e.birthday && <p className="flex items-center gap-2 text-slate-600"><Cake className="size-4 shrink-0 text-slate-400" />{Number(e.birthday.slice(3))} {MONTHS[Number(e.birthday.slice(0, 2)) - 1]}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
