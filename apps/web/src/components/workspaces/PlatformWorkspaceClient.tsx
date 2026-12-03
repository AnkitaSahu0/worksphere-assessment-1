'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FolderKanban, Plus, ShieldCheck, Users } from 'lucide-react';
import type { OrganizationDto, OrganizationStatus } from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { MetricCard } from '@/components/ui/MetricCard';
import { Modal } from '@/components/ui/Modal';
import { FormAlert } from '@/components/ui/FormPrimitives';
import { OrgStatusBadge, PlanBadge } from '@/components/ui/StatusBadge';
import { CreateOrganizationForm } from '@/components/forms/CreateOrganizationForm';

export interface PlatformSummaryDto {
  organizationsCount: number;
  activeOrganizationsCount: number;
  suspendedOrganizationsCount: number;
  totalUsers: number;
  totalProjects: number;
  totalTasks: number;
}

export function PlatformWorkspaceClient({
  initialSummary,
  initialOrganizations,
}: {
  initialSummary: PlatformSummaryDto;
  initialOrganizations: OrganizationDto[];
}) {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['platform', 'summary'],
    queryFn: () => apiRequest<PlatformSummaryDto>('/platform/summary'),
    initialData: initialSummary,
  });

  const orgsQuery = useQuery({
    queryKey: ['platform', 'organizations'],
    queryFn: () => apiRequest<OrganizationDto[]>('/platform/organizations'),
    initialData: initialOrganizations,
  });

  const statusMutation = useMutation({
    mutationFn: ({ orgId, status }: { orgId: string; status: OrganizationStatus }) =>
      apiRequest<OrganizationDto>(`/platform/organizations/${orgId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Status update failed');
    },
  });

  const summary = summaryQuery.data;
  const organizations = orgsQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Platform Control Plane
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Provision tenant organizations, monitor platform capacity, and enforce tenant access
            status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Provision organization</span>
        </button>
      </div>

      {actionError && <FormAlert tone="error" message={actionError} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Organizations"
          value={summary.organizationsCount}
          subtext={`${summary.activeOrganizationsCount} active · ${summary.suspendedOrganizationsCount} suspended`}
          icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Provisioned Users"
          value={summary.totalUsers}
          subtext="Across all tenant workspaces"
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Total Projects"
          value={summary.totalProjects}
          subtext="Tenant-isolated project records"
          icon={<FolderKanban className="h-4 w-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Tracked Tasks"
          value={summary.totalTasks}
          subtext="Active workload items"
          icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      <section aria-labelledby="orgs-heading" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 id="orgs-heading" className="text-sm font-semibold text-slate-900">
            Tenant Organizations
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Suspending an organization immediately blocks member sign-in and API mutations.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Organization
                </th>
                <th scope="col" className="px-5 py-3">
                  Slug
                </th>
                <th scope="col" className="px-5 py-3">
                  Plan
                </th>
                <th scope="col" className="px-5 py-3">
                  Members
                </th>
                <th scope="col" className="px-5 py-3">
                  Projects
                </th>
                <th scope="col" className="px-5 py-3">
                  Status
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {organizations.map((org) => {
                const nextStatus: OrganizationStatus =
                  org.status === 'active' ? 'suspended' : 'active';
                return (
                  <tr key={org.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{org.name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{org.slug}</td>
                    <td className="px-5 py-3.5">
                      <PlanBadge plan={org.plan} />
                    </td>
                    <td className="px-5 py-3.5 tabular-nums text-slate-700">{org.memberCount}</td>
                    <td className="px-5 py-3.5 tabular-nums text-slate-700">{org.projectCount}</td>
                    <td className="px-5 py-3.5">
                      <OrgStatusBadge status={org.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={statusMutation.isPending}
                        onClick={() => statusMutation.mutate({ orgId: org.id, status: nextStatus })}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50 ${
                          org.status === 'active'
                            ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                            : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        {org.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Provision new organization"
        description="Creates an isolated tenant workspace and seeds its initial Organization Owner."
      >
        <CreateOrganizationForm
          onSuccess={() => {
            setModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['platform'] });
          }}
        />
      </Modal>
    </div>
  );
}
