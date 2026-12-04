'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckSquare, Flag, FolderKanban, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import {
  createMilestoneSchema,
  MILESTONE_STATUSES,
  PROJECT_STATUSES,
  TASK_STATUSES,
  type CreateMilestoneInput,
  type MemberDto,
  type MilestoneDto,
  type MilestoneStatus,
  type ProjectDto,
  type ProjectStatus,
  type TaskDto,
  type TaskStatus,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { MetricCard } from '@/components/ui/MetricCard';
import { Modal } from '@/components/ui/Modal';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';
import {
  PriorityBadge,
  ProjectStatusBadge,
  TaskStatusBadge,
} from '@/components/ui/StatusBadge';
import { CreateProjectForm } from '@/components/forms/CreateProjectForm';
import { CreateTaskForm } from '@/components/forms/CreateTaskForm';
import { TaskCommentsModal } from './TaskCommentsModal';

export function DeliveryWorkspaceClient({
  initialProjects,
  initialTasks,
  members,
  canManage,
  defaultView = 'overview',
}: {
  initialProjects: ProjectDto[];
  initialTasks: TaskDto[];
  members: MemberDto[];
  canManage: boolean;
  defaultView?: 'overview' | 'projects' | 'tasks';
}) {
  const queryClient = useQueryClient();
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [milestoneProjectId, setMilestoneProjectId] = useState(initialProjects[0]?.id ?? '');
  const [activeCommentTask, setActiveCommentTask] = useState<TaskDto | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<ProjectDto[]>('/projects'),
    initialData: initialProjects,
    staleTime: 30_000,
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiRequest<TaskDto[]>('/tasks'),
    initialData: initialTasks,
    staleTime: 30_000,
  });

  const milestonesQuery = useQuery({
    queryKey: ['milestones'],
    queryFn: () => apiRequest<MilestoneDto[]>('/milestones'),
    staleTime: 30_000,
  });

  const milestoneForm = useForm<CreateMilestoneInput>({
    resolver: zodResolver(createMilestoneSchema),
    defaultValues: { title: '', description: '', dueDate: '2026-12-28', status: 'open' },
  });

  async function onCreateMilestone(values: CreateMilestoneInput) {
    if (!milestoneProjectId) return;
    setErrorMessage(null);
    try {
      await apiRequest<MilestoneDto>(`/projects/${milestoneProjectId}/milestones`, {
        method: 'POST',
        body: JSON.stringify(values),
      });
      milestoneForm.reset();
      setMilestoneModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to create milestone');
    }
  }

  const updateMilestoneMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: MilestoneStatus }) =>
      apiRequest<MilestoneDto>(`/milestones/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to update milestone');
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({
      taskId,
      status,
      assigneeId,
    }: {
      taskId: string;
      status?: TaskStatus;
      assigneeId?: string | null;
    }) =>
      apiRequest<TaskDto>(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(status !== undefined ? { status } : {}),
          ...(assigneeId !== undefined ? { assigneeId } : {}),
        }),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to update task');
    },
  });

  const updateProjectMutation = useMutation({
    mutationFn: ({ projectId, status }: { projectId: string; status: ProjectStatus }) =>
      apiRequest<ProjectDto>(`/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to update project');
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (taskId: string) =>
      apiRequest<{ deleted: boolean }>(`/tasks/${taskId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to delete task');
    },
  });

  const projects = projectsQuery.data;
  const tasks = tasksQuery.data;

  const filteredProjects = projects.filter((p) => {
    const matchesSearch =
      !search.trim() ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.projectKey.toLowerCase().includes(search.toLowerCase());
    return matchesSearch;
  });

  const filteredTasks = tasks.filter((t) => {
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    const matchesSearch =
      !search.trim() ||
      t.title.toLowerCase().includes(search.toLowerCase()) ||
      t.projectKey.toLowerCase().includes(search.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const openTasks = tasks.filter((t) => t.status !== 'done').length;
  const atRiskCount = projects.filter((p) => p.status === 'at_risk').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {defaultView === 'projects'
              ? 'Projects & Milestones'
              : defaultView === 'tasks'
                ? 'Task Execution Board'
                : 'Delivery Overview'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Coordinate active projects, assign delivery tasks, and monitor milestone progress.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setProjectModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New project</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMilestoneProjectId((prev) => prev || projects[0]?.id || '');
                setMilestoneModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Flag className="h-4 w-4" aria-hidden="true" />
              <span>New milestone</span>
            </button>
            <button
              type="button"
              onClick={() => setTaskModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New task</span>
            </button>
          </div>
        )}
      </div>

      {errorMessage && <FormAlert tone="error" message={errorMessage} />}

      {defaultView === 'overview' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Active Projects"
            value={projects.length}
            subtext={`${atRiskCount} marked at risk`}
            icon={<FolderKanban className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="Open Tasks"
            value={openTasks}
            subtext={`${tasks.length - openTasks} completed`}
            icon={<CheckSquare className="h-4 w-4" aria-hidden="true" />}
          />
          <MetricCard
            label="In Review"
            value={tasks.filter((t) => t.status === 'in_review').length}
            subtext="Awaiting sign-off"
          />
          <MetricCard
            label="Team Capacity"
            value={members.length}
            subtext="Active organization members"
          />
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by project key or title..."
            aria-label="Filter projects and tasks"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {defaultView !== 'projects' && (
          <div className="flex items-center gap-2">
            <label htmlFor="task-status-filter" className="text-xs font-medium text-slate-600">
              Task status:
            </label>
            <select
              id="task-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
            >
              <option value="all">All statuses</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {defaultView !== 'tasks' && (
        <section aria-labelledby="projects-section-heading" className="space-y-3">
          <h2 id="projects-section-heading" className="text-sm font-semibold text-slate-900">
            Projects ({filteredProjects.length})
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredProjects.map((project) => {
              const pct =
                project.taskCount > 0
                  ? Math.round((project.completedTaskCount / project.taskCount) * 100)
                  : 0;
              return (
                <article
                  key={project.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700">
                        {project.projectKey}
                      </span>
                      {canManage ? (
                        <select
                          aria-label={`Status for ${project.name}`}
                          value={project.status}
                          disabled={updateProjectMutation.isPending}
                          onChange={(e) =>
                            updateProjectMutation.mutate({
                              projectId: project.id,
                              status: e.target.value as ProjectStatus,
                            })
                          }
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700"
                        >
                          {PROJECT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.replace('_', ' ')}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <ProjectStatusBadge status={project.status} />
                      )}
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-slate-900">{project.name}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                      {project.description || 'No project scope description provided.'}
                    </p>
                  </div>

                  <div className="mt-5 space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>Lead: {project.leadName ?? 'Unassigned'}</span>
                      <span className="tabular-nums">Due {project.targetDate}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {project.completedTaskCount} of {project.taskCount} tasks completed ({pct}%)
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {defaultView !== 'projects' && (
        <section
          aria-labelledby="tasks-section-heading"
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 id="tasks-section-heading" className="text-sm font-semibold text-slate-900">
              Tasks ({filteredTasks.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3">
                    Task
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Priority
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Assignee
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Due Date
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filteredTasks.map((task) => (
                  <tr key={task.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          {task.projectKey}
                        </span>
                        <span className="font-medium text-slate-900">{task.title}</span>
                      </div>
                      {task.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                          {task.description}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td className="px-5 py-3.5">
                      {canManage ? (
                        <select
                          aria-label={`Assignee for ${task.title}`}
                          value={task.assigneeId ?? ''}
                          onChange={(e) =>
                            updateTaskMutation.mutate({
                              taskId: task.id,
                              assigneeId: e.target.value || null,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                        >
                          <option value="">Unassigned</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.fullName}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-700">
                          {task.assigneeName ?? 'Unassigned'}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                      {task.dueDate}
                    </td>
                    <td className="px-5 py-3.5">
                      {canManage ? (
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            updateTaskMutation.mutate({
                              taskId: task.id,
                              status: e.target.value as TaskStatus,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                        >
                          {TASK_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.replace('_', ' ')}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <TaskStatusBadge status={task.status} />
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setActiveCommentTask(task)}
                          aria-label={`Comments for ${task.title}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Comments</span>
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            disabled={deleteTaskMutation.isPending}
                            onClick={() => deleteTaskMutation.mutate(task.id)}
                            aria-label={`Delete ${task.title}`}
                            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {defaultView !== 'tasks' && (milestonesQuery.data?.length ?? 0) > 0 && (
        <section
          aria-labelledby="milestones-section-heading"
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 id="milestones-section-heading" className="text-sm font-semibold text-slate-900">
              Project Milestones ({milestonesQuery.data?.length ?? 0})
            </h2>
          </div>
          <div className="divide-y divide-slate-200">
            {milestonesQuery.data?.map((ms) => (
              <div
                key={ms.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                      {ms.projectKey}
                    </span>
                    <p className="text-sm font-medium text-slate-900">{ms.title}</p>
                  </div>
                  {ms.description && <p className="mt-0.5 text-xs text-slate-500">{ms.description}</p>}
                  <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                    Due {ms.dueDate}
                  </p>
                </div>
                <div className="shrink-0">
                  {canManage ? (
                    <select
                      aria-label={`Status for milestone ${ms.title}`}
                      value={ms.status}
                      onChange={(e) =>
                        updateMilestoneMutation.mutate({
                          id: ms.id,
                          status: e.target.value as MilestoneStatus,
                        })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      {MILESTONE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium capitalize text-slate-700">
                      {ms.status.replace('_', ' ')}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <TaskCommentsModal
        task={activeCommentTask}
        onClose={() => setActiveCommentTask(null)}
        canPost={true}
      />

      {canManage && (
        <>
          <Modal
            open={milestoneModalOpen}
            onClose={() => setMilestoneModalOpen(false)}
            title="Create milestone"
            description="Track key delivery checkpoints for a project."
          >
            <form
              onSubmit={milestoneForm.handleSubmit(onCreateMilestone)}
              noValidate
              className="space-y-4"
            >
              <FormField id="ms-project" label="Project" required>
                <select
                  id="ms-project"
                  value={milestoneProjectId}
                  onChange={(e) => setMilestoneProjectId(e.target.value)}
                  className={inputClassName}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectKey} — {p.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField
                id="ms-title"
                label="Milestone title"
                required
                error={milestoneForm.formState.errors.title?.message}
              >
                <input
                  id="ms-title"
                  type="text"
                  placeholder="e.g. Phase 3: Production Rollout"
                  className={`${inputClassName} ${
                    milestoneForm.formState.errors.title ? inputErrorClassName : ''
                  }`}
                  {...milestoneForm.register('title')}
                />
              </FormField>

              <FormField
                id="ms-desc"
                label="Details"
                error={milestoneForm.formState.errors.description?.message}
              >
                <textarea
                  id="ms-desc"
                  rows={2}
                  placeholder="Describe deliverables for this milestone..."
                  className={inputClassName}
                  {...milestoneForm.register('description')}
                />
              </FormField>

              <FormField
                id="ms-due"
                label="Due date"
                required
                error={milestoneForm.formState.errors.dueDate?.message}
              >
                <input
                  id="ms-due"
                  type="date"
                  className={inputClassName}
                  {...milestoneForm.register('dueDate')}
                />
              </FormField>

              <div className="flex justify-end pt-2">
                <SubmitButton
                  pending={milestoneForm.formState.isSubmitting}
                  label="Create milestone"
                  pendingLabel="Creating..."
                />
              </div>
            </form>
          </Modal>
          <Modal
            open={projectModalOpen}
            onClose={() => setProjectModalOpen(false)}
            title="Create project"
            description="Create a new project for your organization team."
          >
            <CreateProjectForm
              members={members}
              onSuccess={() => {
                setProjectModalOpen(false);
                queryClient.invalidateQueries({ queryKey: ['projects'] });
              }}
            />
          </Modal>

          <Modal
            open={taskModalOpen}
            onClose={() => setTaskModalOpen(false)}
            title="Create task"
            description="Assign a task and due date to a member of your team."
          >
            <CreateTaskForm
              projects={projects}
              members={members}
              onSuccess={() => {
                setTaskModalOpen(false);
                queryClient.invalidateQueries({ queryKey: ['tasks'] });
                queryClient.invalidateQueries({ queryKey: ['projects'] });
              }}
            />
          </Modal>
        </>
      )}
    </div>
  );
}
