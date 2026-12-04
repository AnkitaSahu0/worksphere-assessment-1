import type { AnalyticsSummaryDto } from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import type { SqliteDb } from '../db/sqlite';

interface ProjectRow {
  id: string;
  project_key: string;
  name: string;
  status: string;
  target_date: string;
}

interface TaskRow {
  id: string;
  project_id: string;
  project_key: string;
  title: string;
  status: string;
  priority: string;
  assignee_name: string | null;
  assignee_email: string | null;
  due_date: string;
  created_at: string;
  updated_at: string;
}

function computeLocalFallback(
  organizationId: string,
  projects: ProjectRow[],
  tasks: TaskRow[],
  asOfDate: string,
): AnalyticsSummaryDto {
  const byProject = new Map<string, { total: number; done: number; overdue: number; urgentOpen: number }>();
  for (const p of projects) {
    byProject.set(p.id, { total: 0, done: 0, overdue: 0, urgentOpen: 0 });
  }

  const workloadMap = new Map<
    string,
    { assigned: number; open: number; inProgress: number; completed: number; overdue: number; urgentHigh: number }
  >();
  const statusCounts: Record<string, number> = {};
  const priorityCounts: Record<string, number> = {};
  const cycleHours: number[] = [];

  let completedTotal = 0;
  let overdueTotal = 0;

  for (const t of tasks) {
    statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
    priorityCounts[t.priority] = (priorityCounts[t.priority] ?? 0) + 1;

    const projStats = byProject.get(t.project_id) ?? { total: 0, done: 0, overdue: 0, urgentOpen: 0 };
    projStats.total++;
    const assignee = t.assignee_name?.trim() || 'Unassigned';
    const w = workloadMap.get(assignee) ?? {
      assigned: 0,
      open: 0,
      inProgress: 0,
      completed: 0,
      overdue: 0,
      urgentHigh: 0,
    };
    w.assigned++;

    if (t.status === 'done') {
      projStats.done++;
      completedTotal++;
      w.completed++;
      const startMs = Date.parse(t.created_at);
      const endMs = Date.parse(t.updated_at);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        cycleHours.push(Math.round(((endMs - startMs) / 3_600_000) * 100) / 100);
      }
    } else {
      w.open++;
      if (t.status === 'in_progress') w.inProgress++;
      if (t.due_date < asOfDate) {
        projStats.overdue++;
        overdueTotal++;
        w.overdue++;
      }
      if (t.priority === 'urgent' || t.priority === 'high') {
        projStats.urgentOpen++;
        w.urgentHigh++;
      }
    }

    byProject.set(t.project_id, projStats);
    workloadMap.set(assignee, w);
  }

  const projectHealth = projects
    .map((p) => {
      const c = byProject.get(p.id)!;
      const completionPct = c.total ? Math.round((c.done / c.total) * 10000) / 100 : 0;
      const riskScore = Math.min(
        100,
        c.overdue * 22 +
          c.urgentOpen * 10 +
          (p.status === 'at_risk' ? 25 : 0) +
          (p.status !== 'completed' && p.target_date < asOfDate ? 15 : 0),
      );
      const health_rating: 'on_track' | 'at_risk' | 'critical' =
        riskScore >= 55 || (p.status === 'at_risk' && c.overdue >= 2)
          ? 'critical'
          : riskScore >= 25 || p.status === 'at_risk' || c.overdue >= 1
            ? 'at_risk'
            : 'on_track';
      return {
        project_id: p.id,
        project_key: p.project_key,
        name: p.name,
        status: p.status,
        total_tasks: c.total,
        completed_tasks: c.done,
        overdue_tasks: c.overdue,
        urgent_open_tasks: c.urgentOpen,
        completion_pct: completionPct,
        health_rating,
        risk_score: riskScore,
      };
    })
    .sort((a, b) => b.risk_score - a.risk_score);

  const workload = Array.from(workloadMap.entries())
    .map(([assignee, s]) => {
      const load_level: 'balanced' | 'high' | 'overloaded' =
        s.open >= 5 || s.overdue >= 2 || s.urgentHigh >= 3
          ? 'overloaded'
          : s.open >= 3 || s.overdue >= 1
            ? 'high'
            : 'balanced';
      return {
        assignee,
        assigned_tasks: s.assigned,
        open_tasks: s.open,
        in_progress_tasks: s.inProgress,
        completed_tasks: s.completed,
        overdue_tasks: s.overdue,
        urgent_or_high_open: s.urgentHigh,
        load_level,
      };
    })
    .sort((a, b) => b.open_tasks - a.open_tasks);

  cycleHours.sort((a, b) => a - b);
  const n = cycleHours.length;
  const median =
    n === 0
      ? 0
      : n % 2 === 1
        ? cycleHours[Math.floor(n / 2)]!
        : Math.round(((cycleHours[n / 2 - 1]! + cycleHours[n / 2]!) / 2) * 100) / 100;
  const p90 = n === 0 ? 0 : cycleHours[Math.min(n - 1, Math.max(0, Math.ceil(0.9 * n) - 1))]!;
  const openTasks = tasks.length - completedTotal;

  return {
    organizationId,
    asOfDate,
    source: 'local-fallback',
    projectHealth,
    workload,
    cycleTime: {
      completed_sample_size: n,
      avg_cycle_hours: n ? Math.round((cycleHours.reduce((acc, v) => acc + v, 0) / n) * 100) / 100 : 0,
      median_cycle_hours: median,
      p90_cycle_hours: p90,
      min_cycle_hours: n ? cycleHours[0]! : 0,
      max_cycle_hours: n ? cycleHours[n - 1]! : 0,
    },
    delivery: {
      total_tasks: tasks.length,
      completed_tasks: completedTotal,
      open_tasks: openTasks,
      overdue_tasks: overdueTotal,
      completion_rate_pct: tasks.length ? Math.round((completedTotal / tasks.length) * 10000) / 100 : 0,
      overdue_ratio_pct: openTasks ? Math.round((overdueTotal / openTasks) * 10000) / 100 : 0,
      status_breakdown: statusCounts,
      priority_breakdown: priorityCounts,
    },
  };
}

export async function getOrganizationAnalyticsSummary(
  db: SqliteDb,
  config: AppConfig,
  organizationId: string,
): Promise<AnalyticsSummaryDto> {
  const asOfDate = new Date().toISOString().slice(0, 10);
  const projects = db
    .prepare('SELECT id, project_key, name, status, target_date FROM projects WHERE organization_id = ?')
    .all(organizationId) as unknown as ProjectRow[];

  const tasks = db
    .prepare(
      `SELECT t.id, t.project_id, p.project_key, t.title, t.status, t.priority,
              u.full_name AS assignee_name, u.email AS assignee_email,
              t.due_date, t.created_at, t.updated_at
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.organization_id = ?`,
    )
    .all(organizationId) as unknown as TaskRow[];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${config.analyticsServiceUrl}/api/v1/analytics/overview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Key': config.analyticsServiceKey,
        'X-Tenant-Id': organizationId,
      },
      body: JSON.stringify({
        organization_id: organizationId,
        as_of_date: asOfDate,
        projects,
        tasks: tasks.map((t) => ({
          id: t.id,
          project_id: t.project_id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          assignee_name: t.assignee_name,
          due_date: t.due_date,
          created_at: t.created_at,
          updated_at: t.updated_at,
        })),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        data: {
          project_health: AnalyticsSummaryDto['projectHealth'];
          workload: AnalyticsSummaryDto['workload'];
          cycle_time: AnalyticsSummaryDto['cycleTime'];
          delivery: AnalyticsSummaryDto['delivery'];
          as_of_date: string;
        };
      };
      return {
        organizationId,
        asOfDate: json.data.as_of_date,
        source: 'fastapi',
        projectHealth: json.data.project_health,
        workload: json.data.workload,
        cycleTime: json.data.cycle_time,
        delivery: json.data.delivery,
      };
    }
  } catch {
    // FastAPI standalone service offline -> deterministic fallback keeps UI & API functional
  }

  return computeLocalFallback(organizationId, projects, tasks, asOfDate);
}

export function exportTaskActivityCsv(db: SqliteDb, organizationId: string): string {
  const rows = db
    .prepare(
      `SELECT t.organization_id, p.project_key, t.id AS task_id, t.title,
              COALESCE(u.email, 'unassigned') AS assignee_email,
              t.status, t.priority,
              CASE WHEN t.status = 'done' THEN 'task_completed' ELSE 'task_updated' END AS event_type,
              t.due_date, t.updated_at AS occurred_at,
              CASE
                WHEN t.status = 'done' THEN ROUND((julianday(t.updated_at) - julianday(t.created_at)) * 24.0, 2)
                ELSE ''
              END AS cycle_hours
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.organization_id = ?
       ORDER BY t.updated_at DESC`,
    )
    .all(organizationId) as Record<string, string | number>[];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const headers = [
    'organization_id',
    'project_key',
    'task_id',
    'title',
    'assignee_email',
    'status',
    'priority',
    'event_type',
    'due_date',
    'occurred_at',
    'cycle_hours',
  ];
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(','));
  }
  return lines.join('\n') + '\n';
}
