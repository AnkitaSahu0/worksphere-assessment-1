import type { MemberDto, TeamDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { TeamsWorkspaceClient } from '@/components/workspaces/TeamsWorkspaceClient';

export default async function ManagerTeamsPage() {
  const [teams, members] = await Promise.all([
    serverFetch<TeamDto[]>('/teams'),
    serverFetch<MemberDto[]>('/org/members'),
  ]);

  return <TeamsWorkspaceClient initialTeams={teams} orgMembers={members} canManage={true} />;
}
