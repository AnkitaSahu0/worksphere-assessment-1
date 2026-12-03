import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/auth-guard';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';

const NAV_ITEMS: RoleNavItem[] = [
  { href: '/platform', label: 'Control Plane', icon: 'dashboard' },
  { href: '/platform/organizations', label: 'Organizations', icon: 'organizations' },
  { href: '/platform/audit', label: 'Platform Audit', icon: 'audit' },
];

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const user = await requireServerRole(['platform_admin']);
  return (
    <RoleShell user={user} navItems={NAV_ITEMS}>
      {children}
    </RoleShell>
  );
}
