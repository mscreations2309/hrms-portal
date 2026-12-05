import { useState } from 'react';
import { Plus, Megaphone, Pin, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDocumentTitle } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import {
  Alert, Badge, Button, Card, EmptyState, ErrorState, IconButton, Input, Modal, PageHeader, PageLoader, Textarea, Toggle, useConfirm, useToast,
} from '../components/ui.jsx';

function AnnouncementModal({ open, onClose, onSaved, item }) {
  const toast = useToast();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (open && !v) setV(item ? { title: item.title, body: item.body, pinned: !!item.pinned } : { title: '', body: '', pinned: false });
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
      if (item) await api.put(`/admin/announcements/${item.id}`, v);
      else await api.post('/admin/announcements', v);
      toast.success(item ? 'Announcement updated' : 'Announcement posted');
      onSaved();
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={close} title={item ? 'Edit announcement' : 'New announcement'} size="lg"
      footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="ann-form" loading={busy}>{item ? 'Save' : 'Post'}</Button></>}>
      {v && (
        <form id="ann-form" onSubmit={submit} className="space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          <Input label="Title" required maxLength={150} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
          <Textarea label="Message" rows={6} maxLength={5000} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
          <Toggle checked={v.pinned} onChange={(c) => setV({ ...v, pinned: c })} label="Pin to top" description="Pinned announcements always show first on the dashboard." />
        </form>
      )}
    </Modal>
  );
}

export default function Announcements() {
  const { settings, isAdmin } = useAuth();
  useDocumentTitle('Announcements', settings?.company_name);
  const toast = useToast();
  const confirm = useConfirm();
  const [modal, setModal] = useState(null);
  const { data, loading, error, reload } = useApi('/announcements?limit=200');

  const remove = async (a) => {
    if (!(await confirm({ title: 'Delete announcement?', message: `"${a.title}" will be removed for everyone.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api.del(`/admin/announcements/${a.id}`);
      toast.success('Announcement deleted');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div>
      <PageHeader title="Announcements" subtitle="Company news and updates."
        actions={isAdmin && <Button icon={Plus} onClick={() => setModal({})}>New announcement</Button>} />
      {error ? <ErrorState error={error} onRetry={reload} /> : loading ? <PageLoader /> : !data.length ? (
        <Card><EmptyState icon={Megaphone} title="No announcements yet" description={isAdmin ? 'Share news, policies or celebrations with your team.' : 'Company updates will appear here.'} /></Card>
      ) : (
        <div className="space-y-4">
          {data.map((a) => (
            <Card key={a.id}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">{a.title}</h2>
                    {a.pinned ? <Badge color="amber"><Pin className="size-3" /> Pinned</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{a.author ? `${a.author} · ` : ''}{fmtDateTime(a.created_at)}</p>
                </div>
                {isAdmin && (
                  <div className="flex shrink-0 gap-1">
                    <IconButton icon={Pencil} label="Edit" onClick={() => setModal({ item: a })} />
                    <IconButton icon={Trash2} label="Delete" variant="danger-ghost" onClick={() => remove(a)} />
                  </div>
                )}
              </div>
              {a.body && <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-slate-700">{a.body}</p>}
            </Card>
          ))}
        </div>
      )}
      {isAdmin && <AnnouncementModal open={!!modal} item={modal?.item} onClose={() => setModal(null)} onSaved={reload} />}
    </div>
  );
}
