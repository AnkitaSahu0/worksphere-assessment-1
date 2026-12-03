'use client';

import { useState } from 'react';
import type { AuditLogDto } from '@worksphere/shared';

export function AuditLogViewerClient({
  logs,
  title,
  subtitle,
}: {
  logs: AuditLogDto[];
  title: string;
  subtitle: string;
}) {
  const [query, setQuery] = useState('');

  const filtered = logs.filter((entry) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.actorEmail.toLowerCase().includes(q) ||
      entry.resourceType.toLowerCase().includes(q) ||
      entry.requestId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search action, actor, or request ID..."
          aria-label="Filter audit events"
          className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Timestamp
                </th>
                <th scope="col" className="px-5 py-3">
                  Action
                </th>
                <th scope="col" className="px-5 py-3">
                  Actor
                </th>
                <th scope="col" className="px-5 py-3">
                  Resource
                </th>
                <th scope="col" className="px-5 py-3">
                  Request ID
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-5 py-3">
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-800">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-700">{log.actorEmail}</td>
                  <td className="px-5 py-3 text-xs text-slate-600">
                    {log.resourceType}{' '}
                    <span className="font-mono text-slate-400">({log.resourceId})</span>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-500">{log.requestId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
