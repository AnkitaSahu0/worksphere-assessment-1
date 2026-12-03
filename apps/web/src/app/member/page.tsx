import type { TaskDto } from '@worksphere/shared';
import { requireServerRole } from '@/lib/auth-guard';
import { serverFetch } from '@/lib/server-api';
import { MemberWorkspaceClient } from '@/components/workspaces/MemberWorkspaceClient';

export default async function MemberPage() {
  const user = await requireServerRole(['team_member']);
  const tasks = await serverFetch<TaskDto[]>('/tasks');
  return <MemberWorkspaceClient initialTasks={tasks} userId={user.id} />;
}
