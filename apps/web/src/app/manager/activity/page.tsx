import type { ActivityEventDto } from '@worksphere/shared';
import { serverFetch } from '@/lib/server-api';
import { ActivityFeedClient } from '@/components/workspaces/ActivityFeedClient';

export default async function ManagerActivityPage() {
  const events = await serverFetch<ActivityEventDto[]>('/activity?page=1&pageSize=30');
  return <ActivityFeedClient initialEvents={events} />;
}
