import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/auditor', label: 'Audit Trail', icon: 'audit' },
  { href: '/auditor/activity', label: 'Activity Timeline', icon: 'activity' },
  { href: '/auditor/projects', label: 'Projects Snapshot', icon: 'projects' },
];

export default async function AuditorLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['auditor']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
