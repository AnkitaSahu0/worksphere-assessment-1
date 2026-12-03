'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createOrganizationSchema,
  ORGANIZATION_PLANS,
  type CreateOrganizationInput,
  type OrganizationDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function CreateOrganizationForm({
  onSuccess,
}: {
  onSuccess: (org: OrganizationDto) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrganizationInput>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      name: '',
      slug: '',
      plan: 'growth',
      ownerName: '',
      ownerEmail: '',
    },
  });

  async function onSubmit(values: CreateOrganizationInput) {
    setServerError(null);
    try {
      const created = await apiRequest<OrganizationDto>('/platform/organizations', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      reset();
      onSuccess(created);
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to provision organization',
      );
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && <FormAlert tone="error" message={serverError} />}

      <FormField id="org-name" label="Organization name" required error={errors.name?.message}>
        <input
          id="org-name"
          type="text"
          placeholder="e.g. Suryadev Logistics"
          className={`${inputClassName} ${errors.name ? inputErrorClassName : ''}`}
          {...register('name')}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          id="org-slug"
          label="Tenant slug"
          required
          hint="Lowercase letters, numbers, hyphens"
          error={errors.slug?.message}
        >
          <input
            id="org-slug"
            type="text"
            placeholder="suryadev-logistics"
            className={`${inputClassName} font-mono ${errors.slug ? inputErrorClassName : ''}`}
            {...register('slug')}
          />
        </FormField>

        <FormField id="org-plan" label="Subscription tier" required error={errors.plan?.message}>
          <select
            id="org-plan"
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
        <FormField
          id="owner-name"
          label="Initial owner full name"
          required
          error={errors.ownerName?.message}
        >
          <input
            id="owner-name"
            type="text"
            placeholder="Nikhil Kapoor"
            className={`${inputClassName} ${errors.ownerName ? inputErrorClassName : ''}`}
            {...register('ownerName')}
          />
        </FormField>

        <FormField
          id="owner-email"
          label="Initial owner email"
          required
          error={errors.ownerEmail?.message}
        >
          <input
            id="owner-email"
            type="email"
            placeholder="nikhil@suryadev.in"
            className={`${inputClassName} ${errors.ownerEmail ? inputErrorClassName : ''}`}
            {...register('ownerEmail')}
          />
        </FormField>
      </div>

      <div className="flex justify-end pt-2">
        <SubmitButton
          pending={isSubmitting}
          label="Provision organization"
          pendingLabel="Provisioning..."
        />
      </div>
    </form>
  );
}
