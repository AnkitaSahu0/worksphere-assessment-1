'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import type { ActivityEventDto } from '@worksphere/shared';
import { apiRequest } from '@/lib/api-client';

const ENTITY_TYPES = ['all', 'project', 'milestone', 'task', 'comment', 'team'] as const;

export function ActivityFeedClient({ initialEvents }: { initialEvents: ActivityEventDto[] }) {
  const [entityFilter, setEntityFilter] = useState<string>('all');

  const activityQuery = useQuery({
    queryKey: ['activity', entityFilter],
    queryFn: () =>
      apiRequest<ActivityEventDto[]>(
        `/activity?page=1&pageSize=30&entityType=${encodeURIComponent(entityFilter)}`,
      ),
    initialData: entityFilter === 'all' ? initialEvents : undefined,
    staleTime: 15_000,
  });

  const events = activityQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Activity Timeline</h1>
          <p className="mt-1 text-sm text-slate-500">
            Real-time log of project updates, milestones, tasks, comments, and team changes.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ENTITY_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setEntityFilter(type)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                entityFilter === type
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {type}
            </button>
          ))}
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        {activityQuery.isLoading ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">Loading activity...</p>
        ) : events.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            No activity recorded for this filter yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {events.map((ev) => (
              <li key={ev.id} className="flex items-start gap-3 px-5 py-4">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                  <Activity className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">{ev.summary}</p>
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {ev.eventType}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    By <span className="font-medium text-slate-700">{ev.actorName}</span> ·{' '}
                    {new Date(ev.createdAt).toLocaleString()}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
