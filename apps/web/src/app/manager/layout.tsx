import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/manager', label: 'Delivery Overview', icon: 'dashboard' },
  { href: '/manager/projects', label: 'Projects & Milestones', icon: 'projects' },
  { href: '/manager/tasks', label: 'Tasks', icon: 'tasks' },
  { href: '/manager/teams', label: 'Teams', icon: 'members' },
  { href: '/manager/activity', label: 'Activity Timeline', icon: 'activity' },
];

export default async function ManagerLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['project_manager']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
