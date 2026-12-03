import type { AuditLogDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { AuditLogViewerClient } from '@/components/workspaces/AuditLogViewerClient';

export default async function AuditorPage() {
  const logs = await serverFetch<AuditLogDto[]>('/org/audit-logs?pageSize=50');
  return (
    <AuditLogViewerClient
      logs={logs}
      title="Compliance Audit Trail"
      subtitle="Read-only verification of tenant access, role changes, and delivery events."
    />
  );
}
