import type { AuditLogDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { AuditLogViewerClient } from '@/components/workspaces/AuditLogViewerClient';

export default async function OwnerAuditPage() {
  const logs = await serverFetch<AuditLogDto[]>('/org/audit-logs?pageSize=50');
  return (
    <AuditLogViewerClient
      logs={logs}
      title="Organization Audit Trail"
      subtitle="Tenant-scoped record of membership, project, and task changes."
    />
  );
}
