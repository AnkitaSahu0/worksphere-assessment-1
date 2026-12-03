'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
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

export function LoginForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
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

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <FormAlert tone="error" title="Sign-in failed" message={serverError} />}

        <FormField id="email" label="Work email" required error={errors.email?.message}>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="name@company.in"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className={`${inputClassName} ${errors.email ? inputErrorClassName : ''}`}
            {...register('email')}
          />
        </FormField>

        <FormField id="password" label="Password" required error={errors.password?.message}>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'password-error' : undefined}
              className={`${inputClassName} pr-10 ${errors.password ? inputErrorClassName : ''}`}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:text-blue-700"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </FormField>

        <SubmitButton
          pending={isSubmitting}
          label="Sign in"
          pendingLabel="Signing in..."
          className="w-full"
        />
      </form>

      <div className="space-y-2 border-t border-slate-200 pt-5 text-sm text-slate-600">
        <p className="flex items-center justify-between gap-2">
          <span>New organization?</span>
          <Link href="/register" className="font-semibold text-blue-700 hover:underline">
            Create workspace
          </Link>
        </p>
        <p className="flex items-center justify-between gap-2">
          <span>Invited to a team?</span>
          <Link href="/accept-invite" className="font-semibold text-blue-700 hover:underline">
            Activate invitation
          </Link>
        </p>
      </div>
    </div>
  );
}
