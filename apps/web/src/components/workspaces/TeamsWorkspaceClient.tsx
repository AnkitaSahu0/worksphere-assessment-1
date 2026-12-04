'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2, UserMinus, Users } from 'lucide-react';
import {
  createTeamSchema,
  type CreateTeamInput,
  type MemberDto,
  type TeamDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';
import { RoleBadge } from '@/components/ui/StatusBadge';

export function TeamsWorkspaceClient({
  initialTeams,
  orgMembers,
  canManage,
}: {
  initialTeams: TeamDto[];
  orgMembers: MemberDto[];
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedAddMember, setSelectedAddMember] = useState<Record<string, string>>({});

  const teamsQuery = useQuery({
    queryKey: ['teams'],
    queryFn: () => apiRequest<TeamDto[]>('/teams'),
    initialData: initialTeams,
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateTeamInput>({
    resolver: zodResolver(createTeamSchema),
    defaultValues: { name: '', description: '', leadUserId: orgMembers[0]?.id ?? '' },
  });

  async function onCreateTeam(values: CreateTeamInput) {
    setErrorMessage(null);
    try {
      await apiRequest<TeamDto>('/teams', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          leadUserId: values.leadUserId || null,
        }),
      });
      reset();
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to create team');
    }
  }

  const addMemberMutation = useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      apiRequest<TeamDto>(`/teams/${teamId}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to add member');
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      apiRequest<TeamDto>(`/teams/${teamId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to remove member');
    },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: (teamId: string) =>
      apiRequest<{ deleted: boolean }>(`/teams/${teamId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMessage(null);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to delete team');
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Teams</h1>
          <p className="mt-1 text-sm text-slate-500">
            Organize members into functional delivery teams and assign team leads.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New team</span>
          </button>
        )}
      </div>

      {errorMessage && <FormAlert tone="error" message={errorMessage} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {teamsQuery.data.map((team) => {
          const existingIds = new Set(team.members.map((m) => m.id));
          const availableToAdd = orgMembers.filter((m) => !existingIds.has(m.id));
          const chosenId = selectedAddMember[team.id] ?? availableToAdd[0]?.id ?? '';

          return (
            <section
              key={team.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                      <Users className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">{team.name}</h2>
                      <p className="text-xs text-slate-500">
                        Lead: {team.leadName ?? 'Unassigned'} · {team.memberCount} members
                      </p>
                    </div>
                  </div>

                  {canManage && (
                    <button
                      type="button"
                      onClick={() => deleteTeamMutation.mutate(team.id)}
                      aria-label={`Delete team ${team.name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {team.description && (
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">{team.description}</p>
                )}

                <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {team.members.length === 0 ? (
                    <li className="px-3 py-3 text-xs text-slate-400">No members added yet.</li>
                  ) : (
                    team.members.map((m) => (
                      <li
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-slate-900">{m.fullName}</p>
                          <p className="truncate text-[11px] text-slate-500">{m.email}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <RoleBadge role={m.role} />
                          {canManage && (
                            <button
                              type="button"
                              onClick={() =>
                                removeMemberMutation.mutate({ teamId: team.id, userId: m.id })
                              }
                              aria-label={`Remove ${m.fullName} from ${team.name}`}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </div>

              {canManage && availableToAdd.length > 0 && (
                <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
                  <select
                    aria-label={`Add member to ${team.name}`}
                    value={chosenId}
                    onChange={(e) =>
                      setSelectedAddMember((prev) => ({ ...prev, [team.id]: e.target.value }))
                    }
                    className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 sm:flex-1"
                  >
                    {availableToAdd.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.email})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!chosenId || addMemberMutation.isPending}
                    onClick={() => addMemberMutation.mutate({ teamId: team.id, userId: chosenId })}
                    className="w-full shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 sm:w-auto"
                  >
                    Add member
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create team"
        description="Group organization members into a dedicated team."
      >
        <form onSubmit={handleSubmit(onCreateTeam)} noValidate className="space-y-4">
          <FormField id="team-name" label="Team name" required error={errors.name?.message}>
            <input
              id="team-name"
              type="text"
              placeholder="e.g. Quality Assurance"
              className={`${inputClassName} ${errors.name ? inputErrorClassName : ''}`}
              {...register('name')}
            />
          </FormField>

          <FormField id="team-desc" label="Description" error={errors.description?.message}>
            <textarea
              id="team-desc"
              rows={2}
              placeholder="Describe what this team owns..."
              className={inputClassName}
              {...register('description')}
            />
          </FormField>

          <FormField id="team-lead" label="Team lead" error={errors.leadUserId?.message}>
            <select id="team-lead" className={inputClassName} {...register('leadUserId')}>
              <option value="">Unassigned</option>
              {orgMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </FormField>

          <div className="flex justify-end pt-2">
            <SubmitButton pending={isSubmitting} label="Create team" pendingLabel="Creating..." />
          </div>
        </form>
      </Modal>
    </div>
  );
}
