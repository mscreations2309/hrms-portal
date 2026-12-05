import { useState } from 'react';
import { Copy, Check, KeyRound } from 'lucide-react';
import { Alert, Button, Modal } from './ui.jsx';

export default function TempPasswordModal({ open, onClose, email, password, title = 'Share these sign-in details' }) {
  const [copied, setCopied] = useState(false);
  const text = `Portal: ${window.location.origin}\nEmail: ${email}\nTemporary password: ${password}\n(You will be asked to set a new password on first sign-in.)`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Modal open={open} onClose={onClose} title={title} dismissable={false}
      footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-emerald-50"><KeyRound className="size-5 text-emerald-600" /></div>
          <p className="text-sm text-slate-600">Send these details to the employee privately (e.g. WhatsApp or email).</p>
        </div>
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm">
          <p><span className="text-slate-500">Portal:</span> {window.location.origin}</p>
          <p><span className="text-slate-500">Email:</span> {email}</p>
          <p><span className="text-slate-500">Temporary password:</span> <strong className="text-slate-900 select-all">{password}</strong></p>
        </div>
        <Button variant="secondary" icon={copied ? Check : Copy} onClick={copy} className="w-full">{copied ? 'Copied!' : 'Copy sign-in details'}</Button>
        <Alert type="warning">This password is shown only once. The employee must change it when they first sign in.</Alert>
      </div>
    </Modal>
  );
}
