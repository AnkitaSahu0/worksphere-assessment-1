import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/manager', label: 'Delivery Overview', icon: 'dashboard' },
  { href: '/manager/projects', label: 'Projects', icon: 'projects' },
  { href: '/manager/tasks', label: 'Tasks', icon: 'tasks' },
];

export default async function ManagerLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['project_manager']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
