'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createInvitationSchema,
  ORG_INVITABLE_ROLES,
  ROLE_LABELS,
  type CreateInvitationInput,
  type InvitationDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function InviteMemberForm({
  onSuccess,
}: {
  onSuccess: (invitation: InvitationDto) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateInvitationInput>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: {
      fullName: '',
      email: '',
      role: 'team_member',
    },
  });

  async function onSubmit(values: CreateInvitationInput) {
    setServerError(null);
    try {
      const invitation = await apiRequest<InvitationDto>('/org/invitations', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      reset();
      onSuccess(invitation);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to send invitation');
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && <FormAlert tone="error" message={serverError} />}

      <FormField id="invite-name" label="Full name" required error={errors.fullName?.message}>
        <input
          id="invite-name"
          type="text"
          placeholder="e.g. Pooja Kulkarni"
          aria-invalid={Boolean(errors.fullName)}
          aria-describedby={errors.fullName ? 'invite-name-error' : undefined}
          className={`${inputClassName} ${errors.fullName ? inputErrorClassName : ''}`}
          {...register('fullName')}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id="invite-email" label="Work email" required error={errors.email?.message}>
          <input
            id="invite-email"
            type="email"
            placeholder="pooja@bharatcloud.in"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'invite-email-error' : undefined}
            className={`${inputClassName} ${errors.email ? inputErrorClassName : ''}`}
            {...register('email')}
          />
        </FormField>

        <FormField id="invite-role" label="Assigned role" required error={errors.role?.message}>
          <select
            id="invite-role"
            className={`${inputClassName} ${errors.role ? inputErrorClassName : ''}`}
            {...register('role')}
          >
            {ORG_INVITABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="flex justify-end pt-2">
        <SubmitButton
          pending={isSubmitting}
          label="Send invitation"
          pendingLabel="Sending..."
        />
      </div>
    </form>
  );
}
