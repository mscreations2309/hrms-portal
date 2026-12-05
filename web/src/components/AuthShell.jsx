import { CalendarCheck, Plane, Wallet, ShieldCheck } from 'lucide-react';

export default function AuthShell({ children, company }) {
  return (
    <div className="flex min-h-screen">
      <div className="relative hidden w-[44%] overflow-hidden bg-gradient-to-br from-indigo-950 via-indigo-800 to-violet-700 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-white/5" />
        <div className="absolute -bottom-32 -left-16 size-[28rem] rounded-full bg-white/5" />
        <div className="relative flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-lg font-bold ring-1 ring-white/25">
            {(company || 'H')[0].toUpperCase()}
          </div>
          <span className="text-lg font-semibold">{company || 'HRMS Portal'}</span>
        </div>
        <div className="relative mt-auto mb-auto max-w-md">
          <h2 className="text-4xl leading-tight font-bold">Everything your team needs, in one place.</h2>
          <p className="mt-4 text-indigo-100/80">Attendance, leave, payslips and reimbursements — simple for employees, effortless for admins.</p>
          <ul className="mt-10 space-y-4 text-sm text-indigo-50">
            {[
              [CalendarCheck, 'One-click check-in and attendance calendar'],
              [Plane, 'Apply for leave and track balances in real time'],
              [Wallet, 'Monthly payslips you can download any time'],
              [ShieldCheck, 'Secure sign-in with automatic daily backups'],
            ].map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex size-8 items-center justify-center rounded-lg bg-white/10"><Icon className="size-4" /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-200/60">© {new Date().getFullYear()} {company || 'HRMS Portal'}</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
