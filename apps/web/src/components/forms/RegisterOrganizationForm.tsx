'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import {
  ORGANIZATION_PLANS,
  registerOrganizationSchema,
  ROLE_HOME_ROUTE,
  type AuthUser,
  type RegisterOrganizationInput,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function RegisterOrganizationForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [slugEditedManually, setSlugEditedManually] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterOrganizationInput>({
    resolver: zodResolver(registerOrganizationSchema),
    defaultValues: {
      organizationName: '',
      slug: '',
      plan: 'growth',
      fullName: '',
      email: '',
      password: '',
    },
  });

  async function onSubmit(values: RegisterOrganizationInput) {
    setServerError(null);
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/register-organization', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      router.push(ROLE_HOME_ROUTE[data.user.role]);
      router.refresh();
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to register organization.',
      );
    }
  }

  const orgNameField = register('organizationName', {
    onChange: (e) => {
      if (!slugEditedManually) {
        setValue('slug', toSlug(e.target.value), { shouldValidate: true });
      }
    },
  });

  const slugField = register('slug', {
    onChange: () => setSlugEditedManually(true),
  });

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <FormAlert tone="error" title="Registration failed" message={serverError} />}

        <FormField
          id="reg-org-name"
          label="Organization name"
          required
          error={errors.organizationName?.message}
        >
          <input
            id="reg-org-name"
            type="text"
            placeholder="e.g. Suryadev Logistics"
            className={`${inputClassName} ${errors.organizationName ? inputErrorClassName : ''}`}
            {...orgNameField}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="reg-slug"
            label="Workspace URL slug"
            required
            hint="Used as your organization identifier"
            error={errors.slug?.message}
          >
            <input
              id="reg-slug"
              type="text"
              placeholder="suryadev-logistics"
              className={`${inputClassName} font-mono ${errors.slug ? inputErrorClassName : ''}`}
              {...slugField}
            />
          </FormField>

          <FormField id="reg-plan" label="Plan" required error={errors.plan?.message}>
            <select
              id="reg-plan"
              className={`${inputClassName} ${errors.plan ? inputErrorClassName : ''}`}
              {...register('plan')}
            >
              {ORGANIZATION_PLANS.map((plan) => (
                <option key={plan} value={plan}>
                  {plan.charAt(0).toUpperCase() + plan.slice(1)}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="reg-name" label="Your full name" required error={errors.fullName?.message}>
            <input
              id="reg-name"
              type="text"
              placeholder="Nikhil Kapoor"
              className={`${inputClassName} ${errors.fullName ? inputErrorClassName : ''}`}
              {...register('fullName')}
            />
          </FormField>

          <FormField id="reg-email" label="Work email" required error={errors.email?.message}>
            <input
              id="reg-email"
              type="email"
              placeholder="nikhil@suryadev.in"
              className={`${inputClassName} ${errors.email ? inputErrorClassName : ''}`}
              {...register('email')}
            />
          </FormField>
        </div>

        <FormField
          id="reg-password"
          label="Password"
          required
          hint="Minimum 8 characters"
          error={errors.password?.message}
        >
          <div className="relative">
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Create a strong password"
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
          label="Create organization workspace"
          pendingLabel="Creating workspace..."
          className="w-full"
        />
      </form>

      <p className="border-t border-slate-200 pt-4 text-center text-sm text-slate-600">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-blue-700 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
