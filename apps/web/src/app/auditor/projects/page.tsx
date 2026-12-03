import type { MemberDto, ProjectDto, TaskDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { DeliveryWorkspaceClient } from '@/components/workspaces/DeliveryWorkspaceClient';

export default async function AuditorProjectsPage() {
  const [projects, tasks, members] = await Promise.all([
    serverFetch<ProjectDto[]>('/projects'),
    serverFetch<TaskDto[]>('/tasks'),
    serverFetch<MemberDto[]>('/org/members'),
  ]);

  return (
    <DeliveryWorkspaceClient
      initialProjects={projects}
      initialTasks={tasks}
      members={members}
      canManage={false}
      defaultView="projects"
    />
  );
}
