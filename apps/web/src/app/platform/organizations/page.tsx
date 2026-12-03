import type { OrganizationDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import {
  PlatformWorkspaceClient,
  type PlatformSummaryDto,
} from '@/components/workspaces/PlatformWorkspaceClient';

export default async function PlatformOrganizationsPage() {
  const [summary, organizations] = await Promise.all([
    serverFetch<PlatformSummaryDto>('/platform/summary'),
    serverFetch<OrganizationDto[]>('/platform/organizations'),
  ]);

  return (
    <PlatformWorkspaceClient initialSummary={summary} initialOrganizations={organizations} />
  );
}
