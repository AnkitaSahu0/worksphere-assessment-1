import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE } from '@worksphere/shared';
import { getServerSession } from '@/lib/auth-guard';
import { AcceptInviteForm } from '@/components/forms/AcceptInviteForm';

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; email?: string }>;
}) {
  const user = await getServerSession();
  if (user) {
    redirect(ROLE_HOME_ROUTE[user.role]);
  }

  const params = await searchParams;

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white">
            WS
          </div>
          <span className="text-base font-semibold tracking-tight text-slate-900">WorkSphere</span>
        </div>

        <div className="mt-6 mb-6">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Accept team invitation
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Enter your invitation code and choose a password to join your organization.
          </p>
        </div>

        <AcceptInviteForm
          defaultInvitationId={params.id ?? ''}
          defaultEmail={params.email ?? ''}
        />
      </div>
    </div>
  );
}
