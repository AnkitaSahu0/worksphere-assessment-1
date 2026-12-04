import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/member', label: 'My Work', icon: 'tasks' },
  { href: '/member/projects', label: 'Projects', icon: 'projects' },
  { href: '/member/activity', label: 'Activity Timeline', icon: 'activity' },
];

export default async function MemberLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['team_member']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
