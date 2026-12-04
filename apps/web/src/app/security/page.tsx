import { redirect } from 'next/navigation';
import { ROLE_HOME_ROUTE, type AuthSessionDto } from '@worksphere/shared';
import { getServerSession } from '@/lib/auth-guard';
import { serverFetch } from '@/lib/server-api';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';
import { SecurityWorkspaceClient } from '@/components/workspaces/SecurityWorkspaceClient';

export default async function SecurityPage() {
  const user = await getServerSession();
  if (!user) {
    redirect('/login');
  }

  const sessions = await serverFetch<AuthSessionDto[]>('/auth/sessions');
  const navItems: RoleNavItem[] = [
    { href: ROLE_HOME_ROUTE[user.role], label: 'Back to Workspace', icon: 'dashboard' },
    { href: '/security', label: 'Security & Sessions', icon: 'audit' },
  ];

  return (
    <RoleShell user={user} navItems={navItems}>
      <SecurityWorkspaceClient user={user} initialSessions={sessions} />
    </RoleShell>
  );
}
