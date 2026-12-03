import Link from 'next/link';
import type { InvitationDto, MemberDto, ProjectDto, TaskDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { MetricCard } from '@/components/ui/MetricCard';
import { ProjectStatusBadge, RoleBadge } from '@/components/ui/StatusBadge';
import { requireServerRole } from '@/lib/auth-guard';

export default async function OwnerOverviewPage() {
  const user = await requireServerRole(['organization_owner']);
  const [members, invitations, projects, tasks] = await Promise.all([
    serverFetch<MemberDto[]>('/org/members'),
    serverFetch<InvitationDto[]>('/org/invitations'),
    serverFetch<ProjectDto[]>('/projects'),
    serverFetch<TaskDto[]>('/tasks'),
  ]);

  const pendingInvites = invitations.filter((i) => i.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {user.organizationName} — Workspace Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Overview of your team members, active projects, pending invitations, and task progress.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/owner/members"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Manage team
          </Link>
          <Link
            href="/owner/projects"
            className="rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Open projects
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Active Members" value={members.length} subtext="People in your organization" />
        <MetricCard
          label="Pending Invitations"
          value={pendingInvites.length}
          subtext="Waiting to accept"
        />
        <MetricCard label="Projects" value={projects.length} subtext="Ongoing and planned" />
        <MetricCard
          label="Open Tasks"
          value={tasks.filter((t) => t.status !== 'done').length}
          subtext={`${tasks.length} total tasks`}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Organization Projects</h2>
            <Link href="/owner/projects" className="text-xs font-medium text-blue-700 hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-slate-200">
            {projects.map((p) => (
              <div key={p.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    <span className="mr-2 font-mono text-xs text-blue-700">{p.projectKey}</span>
                    {p.name}
                  </p>
                  <p className="text-xs text-slate-500">Lead: {p.leadName ?? 'Unassigned'}</p>
                </div>
                <ProjectStatusBadge status={p.status} />
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Team Directory</h2>
            <Link href="/owner/members" className="text-xs font-medium text-blue-700 hover:underline">
              Invite or edit
            </Link>
          </div>
          <div className="divide-y divide-slate-200">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="text-sm font-medium text-slate-900">{m.fullName}</p>
                  <p className="text-xs text-slate-500">{m.email}</p>
                </div>
                <RoleBadge role={m.role} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
