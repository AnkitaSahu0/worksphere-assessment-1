import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE } from '@worksphere/shared';
import { Lock, ShieldCheck, Layers } from 'lucide-react';
import { getServerSession } from '@/lib/auth-guard';
import { LoginForm } from '@/components/forms/LoginForm';

export default async function LoginPage() {
  const user = await getServerSession();
  if (user) {
    redirect(ROLE_HOME_ROUTE[user.role]);
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-12">
        <div className="flex flex-col justify-between border-b border-slate-200 bg-slate-900 p-8 text-white lg:col-span-5 lg:border-r lg:border-b-0">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold">
                WS
              </div>
              <span className="text-base font-semibold tracking-tight">WorkSphere</span>
            </div>
            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-white">
              Multi-tenant work management with enforced boundaries.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Sign in to access your organization&apos;s projects, tasks, member administration,
              and compliance audit trail.
            </p>
          </div>

          <dl className="mt-10 space-y-4 border-t border-slate-800 pt-6 text-xs text-slate-300">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <div>
                <dt className="font-semibold text-white">Strict tenant isolation</dt>
                <dd className="text-slate-400">
                  Every API query and mutation is scoped by organization ID on the Express server.
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <div>
                <dt className="font-semibold text-white">Role-dedicated layouts</dt>
                <dd className="text-slate-400">
                  Tailored Next.js App Router workspaces for Platform Admins, Owners, Managers,
                  Members, and Auditors.
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <div>
                <dt className="font-semibold text-white">Rotating HttpOnly sessions</dt>
                <dd className="text-slate-400">
                  Short-lived JWT access tokens paired with database-backed refresh revocation.
                </dd>
              </div>
            </div>
          </dl>
        </div>

        <div className="p-6 sm:p-10 lg:col-span-7">
          <div className="mb-6">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">
              Use your WorkSphere account or select a seeded evaluation persona below.
            </p>
          </div>
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
