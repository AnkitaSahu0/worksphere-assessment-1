export * from './roles';
export * from './schemas';

import type { UserRole, OrganizationPlan, OrganizationStatus, ProjectStatus, TaskStatus, TaskPriority } from './index';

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
