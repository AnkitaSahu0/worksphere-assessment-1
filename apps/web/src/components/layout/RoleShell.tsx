'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Building2,
  CheckSquare,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Shield,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, UserRole } from '@worksphere/shared';
import { apiRequest } from '@/lib/api-client';
import { RoleBadge } from '@/components/ui/StatusBadge';

export type NavIconName =
  | 'dashboard'
  | 'organizations'
  | 'projects'
  | 'tasks'
  | 'members'
  | 'invitations'
  | 'audit'
  | 'activity';

export interface RoleNavItem {
  href: string;
  label: string;
  icon: NavIconName;
}

const ICONS: Record<NavIconName, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  organizations: Building2,
  projects: FolderKanban,
  tasks: CheckSquare,
  members: Users,
  invitations: UserPlus,
  audit: ShieldCheck,
  activity: Activity,
};

const ROLE_SURFACE_ACCENT: Record<UserRole, { bar: string; workspaceTag: string }> = {
  platform_admin: {
    bar: 'bg-slate-900 text-white border-slate-800',
    workspaceTag: 'Global Control Plane',
  },
  organization_owner: {
    bar: 'bg-blue-950 text-white border-blue-900',
    workspaceTag: 'Organization Administration',
  },
  project_manager: {
    bar: 'bg-slate-900 text-white border-slate-800',
    workspaceTag: 'Delivery Management',
  },
  team_member: {
    bar: 'bg-slate-900 text-white border-slate-800',
    workspaceTag: 'Execution Workspace',
  },
  auditor: {
    bar: 'bg-slate-900 text-white border-slate-800',
    workspaceTag: 'Compliance & Audit',
  },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'WS';
}

export function RoleShell({
  user,
  navItems,
  children,
}: {
  user: AuthUser;
  navItems: RoleNavItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [sseLive, setSseLive] = useState(false);
  const [liveSummary, setLiveSummary] = useState<string | null>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!user.organizationId || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }
    const es = new EventSource('/api/v1/realtime/stream');
    es.addEventListener('connected', () => setSseLive(true));
    es.addEventListener('workspace.event', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { summary?: string };
        if (parsed.summary) {
          setLiveSummary(parsed.summary);
        }
      } catch {
        // ignore parse errors
      }
      router.refresh();
    });
    es.onerror = () => setSseLive(false);
    return () => {
      es.close();
      setSseLive(false);
    };
  }, [user.organizationId, router]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  const accent = ROLE_SURFACE_ACCENT[user.role];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className={`border-b px-4 py-4 ${accent.bar}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold tracking-tight text-white">
              WS
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-white">WorkSphere</p>
              <p className="text-[11px] font-medium text-slate-300">{accent.workspaceTag}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Organization
        </p>
        <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
          {user.organizationName ?? 'Platform-Wide'}
        </p>
        {user.organizationSlug && (
          <p className="font-mono text-xs text-slate-500">{user.organizationSlug}</p>
        )}
      </div>

      <nav aria-label="Primary workspace navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) => {
          const Icon = ICONS[item.icon];
          const isActive =
            pathname === item.href ||
            (item.href.split('/').length > 2 && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
            {getInitials(user.fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-[11px] text-slate-500">{user.email}</p>
          </div>
        </div>
        {user.organizationId && (
          <Link
            href="/operations"
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Analytics &amp; Ops</span>
          </Link>
        )}
        <Link
          href="/security"
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Security &amp; Sessions</span>
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-blue-700 focus:px-3.5 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        {renderSidebarContent()}
      </aside>

      {/* Mobile slide-over navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            id="mobile-nav-drawer"
            aria-label="Mobile workspace navigation"
            className="relative z-50 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-xl"
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur-xs sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
              <span className="hidden truncate font-medium text-slate-700 sm:inline">
                {user.organizationName ?? 'WorkSphere Platform'}
              </span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate">{user.jobTitle || accent.workspaceTag}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {user.organizationId && sseLive && (
              <span
                title={liveSummary ?? 'Live updates connected'}
                className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 sm:inline-flex"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Live
              </span>
            )}
            <RoleBadge role={user.role} />
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Logout"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? 'Logging out...' : 'Logout'}</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
