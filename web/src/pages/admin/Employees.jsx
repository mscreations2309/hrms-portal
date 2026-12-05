import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search, Users, Download } from 'lucide-react';
import { download } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { fmtDate, fmtMoney, fullName } from '../../lib/format.js';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, StatusBadge, TableWrap, Tabs, useToast } from '../../components/ui.jsx';

export default function Employees() {
  const { settings } = useAuth();
  useDocumentTitle('Employees', settings?.company_name);
  const navigate = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useApi('/employees?status=all');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data || []).filter((e) => (status === 'all' || e.status === status)
      && (!s || [fullName(e), e.email, e.emp_code, e.designation, e.department, e.phone].some((v) => v?.toLowerCase().includes(s))));
  }, [data, q, status]);
  const count = (st) => (data || []).filter((e) => e.status === st).length;

  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader title="Employees" subtitle="Manage your team, their profiles, salaries and access."
        actions={(
          <>
            <Button variant="secondary" icon={Download} onClick={() => download('/admin/reports/employees.csv', 'employees.csv').catch(toast.error)}>Export</Button>
            <Link to="/admin/employees/new"><Button icon={Plus}>Add employee</Button></Link>
          </>
        )} />
      <Tabs value={status} onChange={setStatus} tabs={[
        { value: 'active', label: `Active (${count('active')})` },
        { value: 'inactive', label: `Former (${count('inactive')})` },
        { value: 'all', label: 'All' },
      ]} />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search name, email, code, role…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search employees" />
      </div>
      <Card padded={false}>
        {loading ? <PageLoader /> : !rows.length ? (
          <EmptyState icon={Users} title={q ? 'No matching employees' : 'No employees here yet'}
            description={q ? 'Try a different search term.' : 'Add your first team member to get started.'}
            action={!q && <Link to="/admin/employees/new"><Button icon={Plus}>Add employee</Button></Link>} />
        ) : (
          <TableWrap>
            <table className="table-base">
              <thead><tr><th>Employee</th><th>Code</th><th>Department</th><th>Joined</th><th className="text-right">Monthly gross</th><th>Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((e) => (
                  <tr key={e.id} className="cursor-pointer" onClick={() => navigate(`/admin/employees/${e.id}`)}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar person={e} size="sm" />
                        <div className="min-w-0">
                          <Link to={`/admin/employees/${e.id}`} onClick={(ev) => ev.stopPropagation()} className="font-medium text-slate-900 hover:text-brand-600">
                            {fullName(e)}
                          </Link>
                          {e.role === 'admin' && <Badge color="violet" className="ml-2">Admin</Badge>}
                          <p className="truncate text-xs text-slate-500">{e.designation || e.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-xs">{e.emp_code}</td>
                    <td>{e.department || <span className="text-slate-400">—</span>}</td>
                    <td className="whitespace-nowrap">{fmtDate(e.date_of_joining)}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{e.monthly_gross ? fmtMoney(e.monthly_gross, settings?.currency, { decimals: false }) : <span className="text-amber-600">Not set</span>}</td>
                    <td><StatusBadge status={e.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
