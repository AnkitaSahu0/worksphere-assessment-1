import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/owner', label: 'Workspace Overview', icon: 'dashboard' },
  { href: '/owner/members', label: 'Team & Invitations', icon: 'members' },
  { href: '/owner/teams', label: 'Teams', icon: 'invitations' },
  { href: '/owner/projects', label: 'Projects & Tasks', icon: 'projects' },
  { href: '/owner/activity', label: 'Activity Timeline', icon: 'activity' },
  { href: '/owner/audit', label: 'Audit Trail', icon: 'audit' },
];

export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['organization_owner']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
