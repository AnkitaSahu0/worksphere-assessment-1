import type { ActivityEventDto } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';
import {
  findActivityEvents,
  insertActivityEvent,
  type InsertActivityParams,
} from '../repositories/activityRepository';

import { emitOrgRealtimeEvent } from './realtimeService';

export function recordActivity(db: SqliteDb, params: InsertActivityParams): void {
  insertActivityEvent(db, params);
  emitOrgRealtimeEvent({
    organizationId: params.organizationId,
    eventType: params.eventType,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary,
  });
}

export function listActivityHistory(
  db: SqliteDb,
  options: {
    organizationId: string;
    entityType?: string;
    entityId?: string;
    page?: number;
    pageSize?: number;
  },
): { items: ActivityEventDto[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 25));

  const result = findActivityEvents(db, {
    organizationId: options.organizationId,
    entityType: options.entityType,
    entityId: options.entityId,
    page,
    pageSize,
  });

  return {
    items: result.items,
    total: result.total,
    page,
    pageSize,
  };
}
