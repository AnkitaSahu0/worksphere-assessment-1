'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { TASK_STATUSES, type TaskDto, type TaskStatus } from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { MetricCard } from '@/components/ui/MetricCard';
import { FormAlert } from '@/components/ui/FormPrimitives';
import { PriorityBadge, TaskStatusBadge } from '@/components/ui/StatusBadge';
import { TaskCommentsModal } from './TaskCommentsModal';

export function MemberWorkspaceClient({
  initialTasks,
  userId,
}: {
  initialTasks: TaskDto[];
  userId: string;
}) {
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(true);
  const [activeCommentTask, setActiveCommentTask] = useState<TaskDto | null>(null);

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiRequest<TaskDto[]>('/tasks'),
    initialData: initialTasks,
    staleTime: 30_000,
  });

  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
      apiRequest<TaskDto>(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to update task status');
    },
  });

  const allTasks = tasksQuery.data;
  const myTasks = allTasks.filter((t) => t.assigneeId === userId);
  const visibleTasks = onlyMine ? myTasks : allTasks;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">My Work</h1>
          <p className="mt-1 text-sm text-slate-500">
            Update progress on tasks assigned to you and view your team&apos;s ongoing work.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setOnlyMine(true)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              onlyMine ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Assigned to me ({myTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyMine(false)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              !onlyMine ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All org tasks ({allTasks.length})
          </button>
        </div>
      </div>

      {errorMessage && <FormAlert tone="error" message={errorMessage} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricCard
          label="Assigned to Me"
          value={myTasks.length}
          subtext="Active items in your queue"
        />
        <MetricCard
          label="In Progress"
          value={myTasks.filter((t) => t.status === 'in_progress').length}
          subtext="Currently executing"
        />
        <MetricCard
          label="Completed"
          value={myTasks.filter((t) => t.status === 'done').length}
          subtext="Delivered tasks"
        />
      </div>

      <section aria-labelledby="member-tasks-heading" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 id="member-tasks-heading" className="text-sm font-semibold text-slate-900">
            {onlyMine ? 'My Assigned Tasks' : 'Organization Task Directory'}
          </h2>
        </div>

        <div className="divide-y divide-slate-200">
          {visibleTasks.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">
              No tasks found in this view.
            </p>
          ) : (
            visibleTasks.map((task) => {
              const isMine = task.assigneeId === userId;
              return (
                <div
                  key={task.id}
                  className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {task.projectKey}
                      </span>
                      <p className="text-sm font-semibold text-slate-900">{task.title}</p>
                      <PriorityBadge priority={task.priority} />
                    </div>
                    {task.description && (
                      <p className="text-xs text-slate-500">{task.description}</p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Assignee: {task.assigneeName ?? 'Unassigned'} · Due{' '}
                      <span className="font-mono tabular-nums">{task.dueDate}</span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveCommentTask(task)}
                      aria-label={`Comments for ${task.title}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Comments</span>
                    </button>
                    {isMine ? (
                      <select
                        aria-label={`Status for ${task.title}`}
                        value={task.status}
                        disabled={statusMutation.isPending}
                        onChange={(e) =>
                          statusMutation.mutate({
                            taskId: task.id,
                            status: e.target.value as TaskStatus,
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                      >
                        {TASK_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.replace('_', ' ')}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="flex items-center gap-2">
                        <TaskStatusBadge status={task.status} />
                        <span className="text-[11px] text-slate-400">Read-only</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      <TaskCommentsModal
        task={activeCommentTask}
        onClose={() => setActiveCommentTask(null)}
        canPost={true}
      />
    </div>
  );
}
