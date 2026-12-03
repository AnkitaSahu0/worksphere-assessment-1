'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import {
  acceptInvitationSchema,
  ROLE_HOME_ROUTE,
  type AcceptInvitationInput,
  type AuthUser,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function AcceptInviteForm({
  defaultInvitationId = '',
  defaultEmail = '',
}: {
  defaultInvitationId?: string;
  defaultEmail?: string;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInvitationInput>({
    resolver: zodResolver(acceptInvitationSchema),
    defaultValues: {
      invitationId: defaultInvitationId,
      email: defaultEmail,
      password: '',
    },
  });

  async function onSubmit(values: AcceptInvitationInput) {
    setServerError(null);
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/accept-invite', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      router.push(ROLE_HOME_ROUTE[data.user.role]);
      router.refresh();
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to activate invitation.',
      );
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <FormAlert tone="error" title="Activation failed" message={serverError} />}

        <FormField
          id="invite-code"
          label="Invitation code"
          required
          hint="Provided by your Organization Owner"
          error={errors.invitationId?.message}
        >
          <input
            id="invite-code"
            type="text"
            placeholder="inv-xxxxxxxx"
            className={`${inputClassName} font-mono ${errors.invitationId ? inputErrorClassName : ''}`}
            {...register('invitationId')}
          />
        </FormField>

        <FormField id="invite-email" label="Invited email" required error={errors.email?.message}>
          <input
            id="invite-email"
            type="email"
            placeholder="name@company.in"
            className={`${inputClassName} ${errors.email ? inputErrorClassName : ''}`}
            {...register('email')}
          />
        </FormField>

        <FormField
          id="invite-password"
          label="Create password"
          required
          hint="Minimum 8 characters"
          error={errors.password?.message}
        >
          <div className="relative">
            <input
              id="invite-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Set your workspace password"
              className={`${inputClassName} pr-10 ${errors.password ? inputErrorClassName : ''}`}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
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
          label="Activate account"
          pendingLabel="Activating..."
          className="w-full"
        />
      </form>

      <p className="border-t border-slate-200 pt-4 text-center text-sm text-slate-600">
        Already activated?{' '}
        <Link href="/login" className="font-semibold text-blue-700 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
