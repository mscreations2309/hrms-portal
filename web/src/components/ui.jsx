import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle, Inbox, ChevronLeft, ChevronRight } from 'lucide-react';
import { initials, fmtMonth, shiftMonth } from '../lib/format.js';

export const cx = (...c) => c.filter(Boolean).join(' ');

// ---------- Button ----------
const VARIANTS = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm disabled:bg-brand-300',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-sm disabled:text-slate-400',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm disabled:bg-rose-300',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm disabled:bg-emerald-300',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300',
  'danger-ghost': 'text-rose-600 hover:bg-rose-50 disabled:text-rose-300',
};
const SIZES = { xs: 'px-2 py-1 text-xs gap-1', sm: 'px-3 py-1.5 text-sm gap-1.5', md: 'px-4 py-2 text-sm gap-2', lg: 'px-5 py-2.5 text-base gap-2' };

export function Button({ variant = 'primary', size = 'md', loading = false, icon: Icon, children, className, disabled, type = 'button', ...rest }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap transition disabled:cursor-not-allowed', VARIANTS[variant], SIZES[size], className)}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className={size === 'xs' ? 'size-3.5' : 'size-4'} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, variant = 'ghost', ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={cx('inline-flex size-8 items-center justify-center rounded-lg transition', VARIANTS[variant], className)} {...rest}>
      <Icon className="size-4" />
    </button>
  );
}

// ---------- Form fields ----------
export function Field({ label, hint, error, required, children, className, htmlFor }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function Input({ label, hint, error, required, className, inputClassName, id, ...rest }) {
  const auto = useId();
  const fid = id || auto;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className} htmlFor={fid}>
      <input id={fid} required={required} className={cx('input', error && 'input-error', inputClassName)} {...rest} />
    </Field>
  );
}

export function Select({ label, hint, error, required, className, children, id, ...rest }) {
  const auto = useId();
  const fid = id || auto;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className} htmlFor={fid}>
      <select id={fid} required={required} className={cx('input pr-8', error && 'input-error')} {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function Textarea({ label, hint, error, required, className, id, rows = 3, ...rest }) {
  const auto = useId();
  const fid = id || auto;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className} htmlFor={fid}>
      <textarea id={fid} rows={rows} required={required} className={cx('input resize-y', error && 'input-error')} {...rest} />
    </Field>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={cx('flex items-start gap-3', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <button
        type="button" role="switch" aria-checked={checked} disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-brand-600' : 'bg-slate-300')}
      >
        <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition', checked ? 'left-4.5' : 'left-0.5')} />
      </button>
      {(label || description) && (
        <span>
          {label && <span className="block text-sm font-medium text-slate-700">{label}</span>}
          {description && <span className="block text-xs text-slate-500">{description}</span>}
        </span>
      )}
    </label>
  );
}

// ---------- Layout bits ----------
export function Card({ title, subtitle, actions, children, className, bodyClassName, padded = true }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx(padded && 'p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, back }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back}
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const BADGE = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
};
export function Badge({ color = 'gray', children, className, dot }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', BADGE[color] || BADGE.gray, className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS = {
  pending: ['amber', 'Pending'], approved: ['green', 'Approved'], rejected: ['red', 'Rejected'], cancelled: ['gray', 'Cancelled'],
  paid: ['blue', 'Paid'], draft: ['amber', 'Draft'], published: ['green', 'Published'], active: ['green', 'Active'], inactive: ['gray', 'Inactive'],
};
export function StatusBadge({ status }) {
  const [c, l] = STATUS[status] || ['gray', status];
  return <Badge color={c} dot>{l}</Badge>;
}

const AVATAR_COLORS = ['bg-indigo-500', 'bg-emerald-500', 'bg-rose-500', 'bg-amber-500', 'bg-cyan-600', 'bg-violet-500', 'bg-orange-500', 'bg-teal-600'];
export function Avatar({ person, name, size = 'md', className }) {
  const label = name || person;
  const text = initials(label);
  const key = typeof label === 'string' ? label : `${label?.first_name}${label?.last_name}`;
  let h = 0;
  for (const ch of key || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const sz = { sm: 'size-7 text-[11px]', md: 'size-9 text-xs', lg: 'size-12 text-base', xl: 'size-16 text-xl' }[size];
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', AVATAR_COLORS[h % AVATAR_COLORS.length], sz, className)} aria-hidden>
      {text}
    </span>
  );
}

export function Spinner({ className }) {
  return <Loader2 className={cx('size-5 animate-spin text-brand-600', className)} />;
}

export function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner className="size-7" />
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-md bg-slate-200/70', className)} />;
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, compact }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'py-8' : 'py-14')}>
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-slate-100">
        <Icon className="size-6 text-slate-400" />
      </div>
      <p className="font-medium text-slate-700">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 text-center">
      <XCircle className="mb-3 size-10 text-rose-400" />
      <p className="font-medium text-slate-700">Could not load this page</p>
      <p className="mt-1 text-sm text-slate-500">{error?.message}</p>
      {onRetry && <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Alert({ type = 'info', title, children, className }) {
  const cfg = {
    info: ['bg-blue-50 border-blue-200 text-blue-800', Info],
    warning: ['bg-amber-50 border-amber-200 text-amber-900', AlertTriangle],
    error: ['bg-rose-50 border-rose-200 text-rose-800', XCircle],
    success: ['bg-emerald-50 border-emerald-200 text-emerald-800', CheckCircle2],
  }[type];
  const Icon = cfg[1];
  return (
    <div className={cx('flex gap-3 rounded-lg border px-4 py-3 text-sm', cfg[0], className)} role={type === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('mb-5 flex gap-1 overflow-x-auto border-b border-slate-200', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value} type="button" role="tab" aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition',
            value === t.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
          )}
        >
          {t.label}
          {t.count > 0 && <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function MonthPicker({ value, onChange, max }) {
  const next = shiftMonth(value, 1);
  return (
    <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white shadow-sm">
      <button type="button" aria-label="Previous month" onClick={() => onChange(shiftMonth(value, -1))} className="rounded-l-lg p-2 text-slate-500 hover:bg-slate-50">
        <ChevronLeft className="size-4" />
      </button>
      <label className="relative min-w-32 cursor-pointer px-2 text-center text-sm font-medium text-slate-700">
        {fmtMonth(value)}
        <input type="month" value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0" aria-label="Choose month" />
      </label>
      <button type="button" aria-label="Next month" disabled={max && next > max} onClick={() => onChange(next)}
        className="rounded-r-lg p-2 text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-30">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, tone = 'brand', hint, onClick }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600', green: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600', cyan: 'bg-cyan-50 text-cyan-600', violet: 'bg-violet-50 text-violet-600',
  };
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={cx('card flex items-center gap-4 p-4 text-left', onClick && 'transition hover:border-brand-300 hover:shadow-md')}>
      {Icon && (
        <div className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl', tones[tone])}>
          <Icon className="size-5" />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-2xl leading-tight font-bold text-slate-900">{value}</p>
        <p className="truncate text-sm text-slate-500">{label}</p>
        {hint && <p className="truncate text-xs text-slate-400">{hint}</p>}
      </div>
    </Comp>
  );
}

// ---------- Modal ----------
export function Modal({ open, onClose, title, description, children, footer, size = 'md', dismissable = true }) {
  const panel = useRef(null);
  // Keep latest callbacks in refs so the effect below runs only when the modal opens/closes.
  // (Re-running it on every parent render would steal focus from the field being typed in.)
  const onCloseRef = useRef(onClose);
  const dismissRef = useRef(dismissable);
  useEffect(() => {
    onCloseRef.current = onClose;
    dismissRef.current = dismissable;
  });
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissRef.current) onCloseRef.current?.();
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => {
      // don't move focus if the user already focused something inside the dialog
      if (panel.current?.contains(document.activeElement) && document.activeElement !== panel.current) return;
      const el = panel.current?.querySelector('[autofocus], input:not([type=hidden]):not([disabled]), select, textarea, button.primary-action');
      (el || panel.current)?.focus();
    }, 20);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div className="animate-fade-in absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={() => dismissable && onClose?.()} />
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}
        className={cx('animate-pop-in relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl outline-none sm:rounded-2xl', widths[size])}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          {dismissable && <IconButton icon={X} label="Close" onClick={onClose} className="-mt-1 -mr-2" />}
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 rounded-b-2xl">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Toasts ----------
const ToastContext = createContext(null);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((type, message, ms = 4000) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-3), { id, type, message }]);
    setTimeout(() => remove(id), ms);
  }, [remove]);
  const api = useRef(null);
  api.current ??= {
    success: (m) => push('success', m),
    error: (m) => push('error', typeof m === 'string' ? m : m?.message || 'Something went wrong', 6000),
    info: (m) => push('info', m),
  };
  const icons = { success: [CheckCircle2, 'text-emerald-500'], error: [XCircle, 'text-rose-500'], info: [Info, 'text-brand-500'] };
  return (
    <ToastContext.Provider value={api.current}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:right-4 sm:left-auto sm:items-end" aria-live="polite">
          {toasts.map((t) => {
            const [Icon, color] = icons[t.type];
            return (
              <div key={t.id} className="animate-toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-lg">
                <Icon className={cx('mt-0.5 size-5 shrink-0', color)} />
                <p className="flex-1 text-sm text-slate-700">{t.message}</p>
                <button type="button" onClick={() => remove(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
                  <X className="size-4" />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

// ---------- Confirm dialog ----------
const ConfirmContext = createContext(null);
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const confirm = useCallback((opts) => new Promise((resolve) => setState({ ...opts, resolve })), []);
  const close = (v) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={!!state} onClose={() => close(false)} size="sm" title={state?.title || 'Are you sure?'}
        footer={(
          <>
            <Button variant="secondary" onClick={() => close(false)}>{state?.cancelLabel || 'Cancel'}</Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} className="primary-action" onClick={() => close(true)}>
              {state?.confirmLabel || 'Confirm'}
            </Button>
          </>
        )}
      >
        <div className="flex gap-3">
          {state?.danger && (
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-50">
              <AlertTriangle className="size-5 text-rose-600" />
            </div>
          )}
          <div className="text-sm text-slate-600">{state?.message}</div>
        </div>
      </Modal>
    </ConfirmContext.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmContext);

// ---------- Table helpers ----------
export function TableWrap({ children, className }) {
  return <div className={cx('overflow-x-auto', className)}>{children}</div>;
}

export function DefinitionList({ items, cols = 2 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-4', cols === 3 ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2')}>
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{k}</dt>
          <dd className="mt-1 text-sm break-words text-slate-800">{v || v === 0 ? v : <span className="text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Small helper for forms: value/onChange binding per field. */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const bind = (name, { type } = {}) => ({
    name,
    value: values[name] ?? '',
    onChange: (e) => {
      const v = type === 'checkbox' ? e.target.checked : e.target.value;
      setValues((s) => ({ ...s, [name]: v }));
    },
  });
  const set = (name, v) => setValues((s) => ({ ...s, [name]: v }));
  return { values, setValues, bind, set };
}
