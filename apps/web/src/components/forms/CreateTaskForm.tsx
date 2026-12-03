'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createTaskSchema,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type CreateTaskInput,
  type MemberDto,
  type ProjectDto,
  type TaskDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function CreateTaskForm({
  projects,
  members,
  onSuccess,
}: {
  projects: ProjectDto[];
  members: MemberDto[];
  onSuccess: (task: TaskDto) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateTaskInput>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      projectId: projects[0]?.id ?? '',
      title: '',
      description: '',
      status: 'todo',
      priority: 'medium',
      assigneeId: members[0]?.id ?? '',
      dueDate: '2026-12-20',
    },
  });

  async function onSubmit(values: CreateTaskInput) {
    setServerError(null);
    try {
      const payload = {
        ...values,
        assigneeId: values.assigneeId ? values.assigneeId : null,
      };
      const created = await apiRequest<TaskDto>('/tasks', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      reset();
      onSuccess(created);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to create task');
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && <FormAlert tone="error" message={serverError} />}

      <FormField id="task-project" label="Project" required error={errors.projectId?.message}>
        <select
          id="task-project"
          className={`${inputClassName} ${errors.projectId ? inputErrorClassName : ''}`}
          {...register('projectId')}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectKey} — {p.name}
            </option>
          ))}
        </select>
      </FormField>

      <FormField id="task-title" label="Task title" required error={errors.title?.message}>
        <input
          id="task-title"
          type="text"
          placeholder="e.g. Review client feedback form layout"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? 'task-title-error' : undefined}
          className={`${inputClassName} ${errors.title ? inputErrorClassName : ''}`}
          {...register('title')}
        />
      </FormField>

      <FormField id="task-description" label="Details" error={errors.description?.message}>
        <textarea
          id="task-description"
          rows={2}
          placeholder="Add helpful instructions or checklist items for the assignee..."
          className={`${inputClassName} ${errors.description ? inputErrorClassName : ''}`}
          {...register('description')}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id="task-assignee" label="Assignee" error={errors.assigneeId?.message}>
          <select
            id="task-assignee"
            className={`${inputClassName} ${errors.assigneeId ? inputErrorClassName : ''}`}
            {...register('assigneeId')}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        </FormField>

        <FormField id="task-due" label="Due date" required error={errors.dueDate?.message}>
          <input
            id="task-due"
            type="date"
            className={`${inputClassName} ${errors.dueDate ? inputErrorClassName : ''}`}
            {...register('dueDate')}
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id="task-priority" label="Priority" required error={errors.priority?.message}>
          <select
            id="task-priority"
            className={`${inputClassName} ${errors.priority ? inputErrorClassName : ''}`}
            {...register('priority')}
          >
            {TASK_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {priority.charAt(0).toUpperCase() + priority.slice(1)}
              </option>
            ))}
          </select>
        </FormField>

        <FormField id="task-status" label="Initial status" required error={errors.status?.message}>
          <select
            id="task-status"
            className={`${inputClassName} ${errors.status ? inputErrorClassName : ''}`}
            {...register('status')}
          >
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.replace('_', ' ')}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="flex justify-end pt-2">
        <SubmitButton pending={isSubmitting} label="Create task" pendingLabel="Creating..." />
      </div>
    </form>
  );
}
