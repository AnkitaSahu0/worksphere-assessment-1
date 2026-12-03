import type { AuditLogDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { AuditLogViewerClient } from '@/components/workspaces/AuditLogViewerClient';

export default async function PlatformAuditPage() {
  const logs = await serverFetch<AuditLogDto[]>('/platform/audit-logs?pageSize=50');
  return (
    <AuditLogViewerClient
      logs={logs}
      title="Platform Audit Log"
      subtitle="Immutable cross-tenant governance and authentication events with request ID correlation."
    />
  );
}
