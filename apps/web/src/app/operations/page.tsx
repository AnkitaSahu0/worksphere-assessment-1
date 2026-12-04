import {
  hasPermission,
  ROLE_HOME_ROUTE,
  type AnalyticsSummaryDto,
  type BackgroundJobDto,
  type NotificationDto,
  type OutboundEmailDto,
  type SubscriptionDto,
  type WebhookEndpointDto,
  type WebhookEventDto,
} from '@worksphere/shared';
import { requireServerRole } from '@/lib/auth-guard';
import { serverFetch } from '@/lib/server-api';
import { RoleShell, type RoleNavItem } from '@/components/layout/RoleShell';
import { OperationsWorkspaceClient } from '@/components/workspaces/OperationsWorkspaceClient';

export default async function OperationsPage() {
  const user = await requireServerRole([
    'organization_owner',
    'project_manager',
    'team_member',
    'auditor',
  ]);

  const canViewIntegrations = hasPermission(user.role, 'org:integrations:read');

  const [analytics, jobs, notifications, integrations] = await Promise.all([
    serverFetch<AnalyticsSummaryDto>('/analytics/summary'),
    serverFetch<BackgroundJobDto[]>('/jobs'),
    serverFetch<NotificationDto[]>('/jobs/notifications'),
    canViewIntegrations
      ? serverFetch<{
          subscription: SubscriptionDto | null;
          emails: OutboundEmailDto[];
          webhooks: WebhookEndpointDto[];
          webhookEvents: WebhookEventDto[];
        }>('/integrations/overview')
      : Promise.resolve(null),
  ]);

  const navItems: RoleNavItem[] = [
    { href: ROLE_HOME_ROUTE[user.role], label: 'Back to Workspace', icon: 'dashboard' },
    { href: '/operations', label: 'Analytics & Ops', icon: 'activity' },
    { href: '/security', label: 'Security & Sessions', icon: 'audit' },
  ];

  return (
    <RoleShell user={user} navItems={navItems}>
      <OperationsWorkspaceClient
        user={user}
        initialAnalytics={analytics}
        initialJobs={jobs}
        initialNotifications={notifications}
        initialIntegrations={integrations}
      />
    </RoleShell>
  );
}
