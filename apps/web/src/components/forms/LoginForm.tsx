'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  loginSchema,
  ROLE_HOME_ROUTE,
  type AuthUser,
  type LoginInput,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

interface DemoAccount {
  label: string;
  role: string;
  org: string;
  email: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: 'Rajesh Sharma',
    role: 'Platform Admin',
    org: 'Global',
    email: 'admin@worksphere.io',
  },
  {
    label: 'Ananya Iyer',
    role: 'Organization Owner',
    org: 'BharatCloud Tech',
    email: 'owner@bharatcloud.in',
  },
  {
    label: 'Vikram Deshmukh',
    role: 'Project Manager',
    org: 'BharatCloud Tech',
    email: 'pm@bharatcloud.in',
  },
  {
    label: 'Priya Nair',
    role: 'Team Member',
    org: 'BharatCloud Tech',
    email: 'member@bharatcloud.in',
  },
  {
    label: 'Siddharth Verma',
    role: 'Auditor',
    org: 'BharatCloud Tech',
    email: 'auditor@bharatcloud.in',
  },
  {
    label: 'Kavita Joshi',
    role: 'Organization Owner',
    org: 'Nakshatra Health',
    email: 'owner@nakshatra.in',
  },
];

export function LoginForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  async function onSubmit(values: LoginInput) {
    setServerError(null);
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      router.push(ROLE_HOME_ROUTE[data.user.role]);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to reach authentication service. Verify the API server is running.');
      }
    }
  }

  function fillDemoAccount(email: string) {
    setServerError(null);
    setValue('email', email, { shouldValidate: true });
    setValue('password', 'WorkSphere!2026', { shouldValidate: true });
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <FormAlert tone="error" title="Sign-in failed" message={serverError} />}

        <FormField id="email" label="Work email" required error={errors.email?.message}>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="name@company.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className={`${inputClassName} ${errors.email ? inputErrorClassName : ''}`}
            {...register('email')}
          />
        </FormField>

        <FormField id="password" label="Password" required error={errors.password?.message}>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
            className={`${inputClassName} ${errors.password ? inputErrorClassName : ''}`}
            {...register('password')}
          />
        </FormField>

        <SubmitButton
          pending={isSubmitting}
          label="Sign in to workspace"
          pendingLabel="Authenticating..."
          className="w-full"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
          <Link href="/register" className="font-medium text-blue-700 hover:underline">
            Create new organization
          </Link>
          <Link href="/accept-invite" className="font-medium text-blue-700 hover:underline">
            Accept team invitation
          </Link>
        </div>
      </form>

      <div className="border-t border-slate-200 pt-5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Quick Demo Accounts
          </p>
          <span className="font-mono text-[11px] text-slate-400">Password: WorkSphere!2026</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Click any user below to auto-fill their email and password.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              onClick={() => fillDemoAccount(acct.email)}
              className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <span className="text-xs font-semibold text-slate-900">
                {acct.label} · {acct.role}
              </span>
              <span className="text-[11px] text-slate-500">
                {acct.org} · {acct.email}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
