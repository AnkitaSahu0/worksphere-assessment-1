import {
  hasPermission,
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

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <OperationsWorkspaceClient
        user={user}
        initialAnalytics={analytics}
        initialJobs={jobs}
        initialNotifications={notifications}
        initialIntegrations={integrations}
      />
    </main>
  );
}
