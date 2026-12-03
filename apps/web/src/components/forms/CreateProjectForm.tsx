'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createProjectSchema,
  PROJECT_STATUSES,
  type CreateProjectInput,
  type MemberDto,
  type ProjectDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function CreateProjectForm({
  members,
  onSuccess,
}: {
  members: MemberDto[];
  onSuccess: (project: ProjectDto) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateProjectInput>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: {
      projectKey: '',
      name: '',
      description: '',
      status: 'active',
      leadUserId: members[0]?.id ?? '',
      targetDate: '2027-02-01',
    },
  });

  async function onSubmit(values: CreateProjectInput) {
    setServerError(null);
    try {
      const created = await apiRequest<ProjectDto>('/projects', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      reset();
      onSuccess(created);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to create project');
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && <FormAlert tone="error" message={serverError} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField
          id="project-key"
          label="Project key"
          required
          hint="2–10 uppercase chars"
          error={errors.projectKey?.message}
        >
          <input
            id="project-key"
            type="text"
            placeholder="MKT"
            aria-invalid={Boolean(errors.projectKey)}
            aria-describedby={errors.projectKey ? 'project-key-error' : undefined}
            className={`${inputClassName} font-mono uppercase ${
              errors.projectKey ? inputErrorClassName : ''
            }`}
            {...register('projectKey')}
          />
        </FormField>

        <div className="sm:col-span-2">
          <FormField id="project-name" label="Project name" required error={errors.name?.message}>
            <input
              id="project-name"
              type="text"
              placeholder="e.g. Annual Partner Onboarding"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'project-name-error' : undefined}
              className={`${inputClassName} ${errors.name ? inputErrorClassName : ''}`}
              {...register('name')}
            />
          </FormField>
        </div>
      </div>

      <FormField
        id="project-description"
        label="Scope & objectives"
        error={errors.description?.message}
      >
        <textarea
          id="project-description"
          rows={3}
          placeholder="Describe the project goals, team deliverables, and timeline..."
          className={`${inputClassName} ${errors.description ? inputErrorClassName : ''}`}
          {...register('description')}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField id="project-lead" label="Project lead" required error={errors.leadUserId?.message}>
          <select
            id="project-lead"
            className={`${inputClassName} ${errors.leadUserId ? inputErrorClassName : ''}`}
            {...register('leadUserId')}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        </FormField>

        <FormField id="project-status" label="Status" required error={errors.status?.message}>
          <select
            id="project-status"
            className={`${inputClassName} ${errors.status ? inputErrorClassName : ''}`}
            {...register('status')}
          >
            {PROJECT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace('_', ' ')}
              </option>
            ))}
          </select>
        </FormField>

        <FormField
          id="project-target"
          label="Target date"
          required
          error={errors.targetDate?.message}
        >
          <input
            id="project-target"
            type="date"
            className={`${inputClassName} ${errors.targetDate ? inputErrorClassName : ''}`}
            {...register('targetDate')}
          />
        </FormField>
      </div>

      <div className="flex justify-end pt-2">
        <SubmitButton
          pending={isSubmitting}
          label="Create project"
          pendingLabel="Creating..."
        />
      </div>
    </form>
  );
}
