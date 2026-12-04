export * from './roles';
export * from './schemas';

import type {
  UserRole,
  OrganizationPlan,
  OrganizationStatus,
  ProjectStatus,
  TaskStatus,
  TaskPriority,
  MilestoneStatus,
} from './index';

export interface AuthUser {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  organizationSlug: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  jobTitle: string;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  plan: OrganizationPlan;
  status: OrganizationStatus;
  memberCount: number;
  projectCount: number;
  createdAt: string;
}

export interface MemberDto {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'active' | 'inactive';
  jobTitle: string;
  createdAt: string;
}

export interface InvitationDto {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  role: UserRole;
  invitedByName: string;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: string;
  createdAt: string;
}

export interface ProjectDto {
  id: string;
  organizationId: string;
  projectKey: string;
  name: string;
  description: string;
  status: ProjectStatus;
  leadUserId: string | null;
  leadName: string | null;
  targetDate: string;
  taskCount: number;
  completedTaskCount: number;
  version: number;
  createdAt: string;
}

export interface TaskDto {
  id: string;
  organizationId: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string;
  createdByName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDto {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  requestId: string;
  createdAt: string;
}

export interface TeamMemberSummaryDto {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  jobTitle: string;
}

export interface TeamDto {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  leadUserId: string | null;
  leadName: string | null;
  memberCount: number;
  members: TeamMemberSummaryDto[];
  createdAt: string;
}

export interface MilestoneDto {
  id: string;
  organizationId: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  title: string;
  description: string;
  dueDate: string;
  status: MilestoneStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CommentDto {
  id: string;
  organizationId: string;
  taskId: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  createdAt: string;
}

export interface ActivityEventDto {
  id: string;
  organizationId: string;
  actorId: string | null;
  actorName: string;
  entityType: string;
  entityId: string;
  eventType: string;
  summary: string;
  createdAt: string;
}

export interface AttachmentDto {
  id: string;
  organizationId: string;
  taskId: string;
  uploadedById: string;
  uploadedByName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: string;
  createdAt: string;
}

export interface MembershipDto {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRole;
  status: 'active' | 'inactive';
  joinedAt: string;
}

export interface AuthSessionDto {
  id: string;
  familyId: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

export type JobStatus = 'pending' | 'processing' | 'completed' | 'dead_letter';

export interface BackgroundJobDto {
  id: string;
  organizationId: string | null;
  jobType: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  idempotencyKey: string | null;
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lockedBy: string | null;
  lockedAt: string | null;
  lastError: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  organizationId: string;
  userId: string;
  title: string;
  message: string;
  eventType: string;
  resourceType: string;
  resourceId: string;
  readAt: string | null;
  createdAt: string;
}

export interface OutboundEmailDto {
  id: string;
  organizationId: string | null;
  recipientEmail: string;
  subject: string;
  bodyPreview: string;
  provider: string;
  providerMessageId: string | null;
  status: 'queued' | 'sent' | 'failed';
  createdAt: string;
  sentAt: string | null;
}

export interface WebhookEndpointDto {
  id: string;
  organizationId: string;
  targetUrl: string;
  eventTypes: string[];
  secretLast4: string;
  status: 'active' | 'disabled';
  createdAt: string;
}

export interface WebhookEventDto {
  provider: string;
  eventId: string;
  organizationId: string | null;
  eventType: string;
  status: 'processed' | 'ignored';
  receivedAt: string;
}

export interface SubscriptionDto {
  organizationId: string;
  provider: string;
  providerCustomerId: string;
  providerSubscriptionId: string;
  plan: OrganizationPlan;
  status: 'active' | 'past_due' | 'canceled';
  currentPeriodEnd: string;
  updatedAt: string;
}

export interface AnalyticsSummaryDto {
  organizationId: string;
  asOfDate: string;
  source: 'fastapi' | 'local-fallback';
  projectHealth: Array<{
    project_id: string;
    project_key: string;
    name: string;
    status: string;
    total_tasks: number;
    completed_tasks: number;
    overdue_tasks: number;
    urgent_open_tasks: number;
    completion_pct: number;
    health_rating: 'on_track' | 'at_risk' | 'critical';
    risk_score: number;
  }>;
  workload: Array<{
    assignee: string;
    assigned_tasks: number;
    open_tasks: number;
    in_progress_tasks: number;
    completed_tasks: number;
    overdue_tasks: number;
    urgent_or_high_open: number;
    load_level: 'balanced' | 'high' | 'overloaded';
  }>;
  cycleTime: {
    completed_sample_size: number;
    avg_cycle_hours: number;
    median_cycle_hours: number;
    p90_cycle_hours: number;
    min_cycle_hours: number;
    max_cycle_hours: number;
  };
  delivery: {
    total_tasks: number;
    completed_tasks: number;
    open_tasks: number;
    overdue_tasks: number;
    completion_rate_pct: number;
    overdue_ratio_pct: number;
    status_breakdown: Record<string, number>;
    priority_breakdown: Record<string, number>;
  };
}

export interface ApiMeta {
  page?: number;
  pageSize?: number;
  total?: number;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: ApiMeta;
  requestId: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
    requestId: string;
  };
}
