import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { ROLE_HOME_ROUTE, ROLE_LABELS } from '@worksphere/shared';
import { getServerSession } from '@/lib/auth-guard';

export default async function UnauthorizedPage() {
  const user = await getServerSession();
  if (!user) {
    redirect('/login');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">Access restricted</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your current role (<span className="font-medium text-slate-900">{ROLE_LABELS[user.role]}</span>)
          does not have permission to open that workspace route.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            href={ROLE_HOME_ROUTE[user.role]}
            className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Return to my workspace
          </Link>
        </div>
      </div>
    </div>
  );
}
