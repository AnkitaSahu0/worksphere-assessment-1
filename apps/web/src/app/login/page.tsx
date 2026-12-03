import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE } from '@worksphere/shared';
import { CheckCircle2 } from 'lucide-react';
import { getServerSession } from '@/lib/auth-guard';
import { LoginForm } from '@/components/forms/LoginForm';

export default async function LoginPage() {
  const user = await getServerSession();
  if (user) {
    redirect(ROLE_HOME_ROUTE[user.role]);
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-12">
        <div className="flex flex-col justify-between bg-slate-900 p-8 text-white lg:col-span-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold tracking-tight text-white">
                WS
              </div>
              <span className="text-base font-semibold tracking-tight">WorkSphere</span>
            </div>
            <h1 className="mt-8 text-2xl font-semibold leading-snug tracking-tight text-white">
              Structured project delivery for multi-team organizations.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Plan projects, assign work, manage team access, and keep an auditable record of
              every decision inside your company workspace.
            </p>
          </div>

          <ul className="mt-10 space-y-3 border-t border-slate-800 pt-6 text-xs text-slate-300">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span>Organization-isolated projects, members, and reports</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span>Dedicated views for Owners, Managers, Members, and Auditors</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span>Role-verified backend permissions and activity logging</span>
            </li>
          </ul>
        </div>

        <div className="p-6 sm:p-10 lg:col-span-7">
          <div className="mb-6">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Sign in to WorkSphere
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Enter your work email and password to open your workspace.
            </p>
          </div>
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
