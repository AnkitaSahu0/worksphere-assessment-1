import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE } from '@worksphere/shared';
import { getServerSession } from '@/lib/auth-guard';
import { RegisterOrganizationForm } from '@/components/forms/RegisterOrganizationForm';

export default async function RegisterPage() {
  const user = await getServerSession();
  if (user) {
    redirect(ROLE_HOME_ROUTE[user.role]);
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white">
            WS
          </div>
          <span className="text-base font-semibold tracking-tight text-slate-900">WorkSphere</span>
        </div>

        <div className="mt-6 mb-6">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Create an organization workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Set up an isolated workspace for your company and become the Organization Owner.
          </p>
        </div>

        <RegisterOrganizationForm />
      </div>
    </div>
  );
}
