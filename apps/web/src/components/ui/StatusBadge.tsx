import {
  ROLE_LABELS,
  type OrganizationPlan,
  type OrganizationStatus,
  type ProjectStatus,
  type TaskPriority,
  type TaskStatus,
  type UserRole,
} from '@worksphere/shared';

const BASE_BADGE =
  'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap';

export function RoleBadge({ role }: { role: UserRole }) {
  const styles: Record<UserRole, string> = {
    platform_admin: 'border-slate-300 bg-slate-900 text-white',
    organization_owner: 'border-blue-200 bg-blue-50 text-blue-800',
    project_manager: 'border-teal-200 bg-teal-50 text-teal-800',
    team_member: 'border-slate-200 bg-slate-100 text-slate-700',
    auditor: 'border-amber-200 bg-amber-50 text-amber-800',
  };
  return <span className={`${BASE_BADGE} ${styles[role]}`}>{ROLE_LABELS[role]}</span>;
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const map: Record<ProjectStatus, { label: string; cls: string }> = {
    planning: { label: 'Planning', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
    active: { label: 'Active', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
    at_risk: { label: 'At Risk', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    completed: { label: 'Completed', cls: 'border-blue-200 bg-blue-50 text-blue-800' },
  };
  const cfg = map[status];
  return <span className={`${BASE_BADGE} ${cfg.cls}`}>{cfg.label}</span>;
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const map: Record<TaskStatus, { label: string; cls: string }> = {
    todo: { label: 'To Do', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
    in_progress: { label: 'In Progress', cls: 'border-blue-200 bg-blue-50 text-blue-800' },
    in_review: { label: 'In Review', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    done: { label: 'Done', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  };
  const cfg = map[status];
  return <span className={`${BASE_BADGE} ${cfg.cls}`}>{cfg.label}</span>;
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const map: Record<TaskPriority, { label: string; cls: string }> = {
    low: { label: 'Low', cls: 'border-slate-200 bg-slate-50 text-slate-600' },
    medium: { label: 'Medium', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
    high: { label: 'High', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    urgent: { label: 'Urgent', cls: 'border-rose-200 bg-rose-50 text-rose-800' },
  };
  const cfg = map[priority];
  return <span className={`${BASE_BADGE} ${cfg.cls}`}>{cfg.label}</span>;
}

export function OrgStatusBadge({ status }: { status: OrganizationStatus }) {
  const cls =
    status === 'active'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-rose-200 bg-rose-50 text-rose-800';
  return (
    <span className={`${BASE_BADGE} ${cls}`}>
      {status === 'active' ? 'Active' : 'Suspended'}
    </span>
  );
}

export function PlanBadge({ plan }: { plan: OrganizationPlan }) {
  const labels: Record<OrganizationPlan, string> = {
    starter: 'Starter',
    growth: 'Growth',
    enterprise: 'Enterprise',
  };
  return (
    <span className={`${BASE_BADGE} border-slate-200 bg-white text-slate-700`}>
      {labels[plan]}
    </span>
  );
}
